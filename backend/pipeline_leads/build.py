#!/usr/bin/env python3
"""Monta a proposta comercial (PPTX) a partir do JSON do prompt 03.

Uso pela API: backend/routers/pipeline.py chama `build_pptx_bytes`.
Uso pela linha de comando (a partir de backend/):
    python -m pipeline_leads.build modelo.pptx conteudo.json saida.pptx
Os slides 10 e 11 do modelo (pacotes de imagens) são removidos, então a
proposta final tem 13 slides: 1–8, investimento, manutenção recorrente,
roadmap, encerramento e "Dúvidas?".
"""
import copy
import io
import json
import sys
from pathlib import Path

from pptx import Presentation
from pptx.enum.text import PP_ALIGN
from pptx.util import Emu, Inches, Pt

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"

MODELO = Path(__file__).resolve().parent / "proposta-modelo.pptx"

# Campos obrigatórios por slide (o campo `titulo` é opcional em todos os
# slides que apenas substituem o título do modelo; `formato` do prompt 03).
SLIDE_FIELDS = {
    "s1": {"titulo", "subtitulo", "cliente"},
    "s2": {"colunas"},
    "s3": {"subtitulo", "colunas"},
    "s4": {"cards", "faixa"},
    "s5": {"cards", "faixa"},
    "s6": {"subtitulo", "etapas"},
    "s7": {"cards", "faixa"},
    "s8": {"cards", "faixa"},
    "s9": {"rotulo", "valor", "detalhe", "itens"},
    "s12": {"subtitulo", "blocos"},
    "s13": {"subtitulo", "meses"},
    # O encerramento mantém o texto do modelo; só o nome do cliente muda.
    "s14": {"cliente"},
}

# Quantidade e campos de cada item de lista, por slide.
LIST_FIELDS = {
    "s2": ("colunas", 3, {"numero", "rotulo", "itens"}),
    "s3": ("colunas", 3, {"titulo", "itens"}),
    "s4": ("cards", 3, {"titulo", "texto"}),
    "s5": ("cards", 3, {"titulo", "texto"}),
    "s6": ("etapas", 4, {"titulo", "itens"}),
    "s7": ("cards", 4, {"titulo", "texto"}),
    "s8": ("cards", 3, {"titulo", "texto"}),
    "s12": ("blocos", 3, {"rotulo", "valor", "detalhe"}),
    # O roadmap aceita de 1 a 3 meses: o escopo pode não dizer os três, e a
    # montagem completa o que faltar com "A definir" em vez de recusar a proposta.
    "s13": ("meses", (1, 3), {"titulo", "subtitulo", "itens"}),
}


def validate_conteudo(c):
    """Levanta ValueError com o caminho exato do campo faltando/errado."""
    if not isinstance(c, dict):
        raise ValueError("a raiz do JSON precisa ser um objeto")
    slides = c.get("slides")
    if not isinstance(slides, dict):
        raise ValueError("falta a chave raiz \"slides\"")

    for key, required in SLIDE_FIELDS.items():
        slide = slides.get(key)
        if not isinstance(slide, dict):
            raise ValueError(f"falta o slide {key}")
        missing = [f for f in required if f not in slide]
        if missing:
            raise ValueError(f"{key}: campo(s) faltando: {', '.join(sorted(missing))}")

    for key, (list_name, size, item_fields) in LIST_FIELDS.items():
        items = slides[key].get(list_name)
        if not isinstance(items, list):
            raise ValueError(f"{key}.{list_name} precisa ser uma lista")
        minimo, maximo = (size, size) if isinstance(size, int) else size
        if not minimo <= len(items) <= maximo:
            esperado = str(minimo) if minimo == maximo else f"de {minimo} a {maximo}"
            raise ValueError(f"{key}.{list_name} precisa ter {esperado} itens (tem {len(items)})")
        for i, item in enumerate(items):
            if not isinstance(item, dict):
                raise ValueError(f"{key}.{list_name}[{i}] precisa ser um objeto")
            missing = [f for f in item_fields if f not in item]
            if missing:
                raise ValueError(
                    f"{key}.{list_name}[{i}]: campo(s) faltando: {', '.join(sorted(missing))}"
                )
            if "itens" in item_fields and not isinstance(item.get("itens"), list):
                raise ValueError(f"{key}.{list_name}[{i}].itens precisa ser uma lista")
            if key == "s6" and len(item["itens"]) != 3:
                raise ValueError(f"s6.etapas[{i}].itens precisa ter 3 itens")

    if not isinstance(slides["s9"]["detalhe"], list):
        raise ValueError("s9.detalhe precisa ser uma lista com 2 itens")
    if len(slides["s9"]["detalhe"]) != 2:
        raise ValueError("s9.detalhe precisa ter 2 itens")
    if not isinstance(slides["s9"]["itens"], list):
        raise ValueError("s9.itens precisa ser uma lista")


def shapes_by_id(slide):
    out = {}
    for sh in slide.shapes:
        parts = sh.name.split(";")
        if len(parts) >= 2 and parts[1].isdigit():
            out[int(parts[1])] = sh
    return out


def set_text(shape, texts, like=None):
    """Troca o texto parágrafo a parágrafo, mantendo a formatação do primeiro run.

    `like`: outra forma cujo primeiro parágrafo serve de molde (espaçamento e fonte de listas longas).
    """
    if isinstance(texts, str):
        texts = [texts]
    txBody = shape.text_frame._txBody
    paras = txBody.findall(A + "p")
    if like is not None:
        molde = next(p for p in like.text_frame._txBody.findall(A + "p") if p.find(A + "r") is not None)
        for p in paras:
            txBody.remove(p)
        paras = []
        for _ in texts:
            p = copy.deepcopy(molde)
            txBody.append(p)
            paras.append(p)
    with_run = [p for p in paras if p.find(A + "r") is not None]
    if not with_run:
        raise ValueError(f"{shape.name}: sem run para usar como molde")
    new_paras = []
    for i, text in enumerate(texts):
        if i < len(paras) and paras[i].find(A + "r") is not None:
            p = paras[i]
        else:
            p = copy.deepcopy(with_run[min(i, len(with_run) - 1)] if i < len(with_run) else with_run[-1])
            txBody.append(p)
        runs = p.findall(A + "r")
        for extra in runs[1:]:
            p.remove(extra)
        for br in p.findall(A + "br"):
            p.remove(br)
        runs[0].find(A + "t").text = text
        new_paras.append(p)
    for p in paras:
        if p not in new_paras:
            txBody.remove(p)


def remove_shape(shape):
    shape._element.getparent().remove(shape._element)



def fill(prs, c):
    S = {i + 1: shapes_by_id(s) for i, s in enumerate(prs.slides)}
    d = c["slides"]

    def put(n, sid, text, like=None):
        set_text(S[n][sid], text, like=S[n][like] if like else None)

    def title(n, sid, key):
        if "titulo" in d[key]:
            put(n, sid, d[key]["titulo"])

    s = d["s1"]
    put(1, 23, s["titulo"]); put(1, 24, s["subtitulo"]); put(1, 25, ["Proposta comercial", s["cliente"]])

    s = d["s2"]; title(2, 34, "s2")
    for sid in (44, 49):  # colunas "Parcial" e "A construir" herdam a altura da lista de "Funcionando"
        S[2][sid].height = S[2][39].height
    for col, (n_, l_, i_) in zip(s["colunas"], [(37, 38, 39), (42, 43, 44), (47, 48, 49)]):
        put(2, n_, col["numero"]); put(2, l_, col["rotulo"]); put(2, i_, col["itens"], like=39)

    s = d["s3"]; put(3, 58, s["subtitulo"])
    for col, (t_, i_) in zip(s["colunas"], [(61, 62), (65, 66), (69, 70)]):
        put(3, t_, col["titulo"]); put(3, i_, col["itens"], like=70)

    s = d["s4"]; title(4, 78, "s4")
    for card, (t_, x_) in zip(s["cards"], [(82, 83), (87, 88), (92, 93)]):
        put(4, t_, card["titulo"]); put(4, x_, card["texto"])
    put(4, 94, s["faixa"])

    s = d["s5"]
    for card, (t_, x_) in zip(s["cards"], [(106, 107), (111, 112), (115, 116)]):
        put(5, t_, card["titulo"]); put(5, x_, card["texto"])
    put(5, 117, s["faixa"])

    s = d["s6"]; put(6, 127, s["subtitulo"])
    for et, (t_, i_) in zip(s["etapas"], [(131, 132), (136, 137), (141, 142), (146, 147)]):
        put(6, t_, et["titulo"]); put(6, i_, et["itens"])

    s = d["s7"]
    for card, (t_, x_) in zip(s["cards"], [(159, 160), (164, 165), (169, 170), (174, 175)]):
        put(7, t_, card["titulo"]); put(7, x_, card["texto"])
    put(7, 176, s["faixa"])

    s = d["s8"]
    for card, (t_, x_) in zip(s["cards"], [(188, 189), (193, 194), (198, 199)]):
        put(8, t_, card["titulo"]); put(8, x_, card["texto"])
    put(8, 200, s["faixa"])
    S[8][200].top = S[8][201].top  # faixa sobe para o lugar do cartão removido
    for sid in (201, 202, 203, 204, 205):  # cartão dos consultores
        remove_shape(S[8][sid])

    s = d["s9"]
    put(9, 215, s["rotulo"]); put(9, 216, s["valor"]); put(9, 217, s["detalhe"]); put(9, 221, s["itens"])
    for sid in (215, 216, 217):  # o card do investimento é centralizado na caixa
        for par in S[9][sid].text_frame.paragraphs:
            par.alignment = PP_ALIGN.CENTER

    s = d["s12"]; title(12, 277, "s12"); put(12, 278, s["subtitulo"])
    for b, (l_, v_, x_) in zip(s["blocos"], [(281, 282, 283), (287, 288, 289), (292, 293, 294)]):
        put(12, l_, b["rotulo"]); put(12, v_, b["valor"]); put(12, x_, b["detalhe"])

    s = d["s13"]; put(13, 303, s["subtitulo"])
    meses = list(s["meses"])[:3]
    while len(meses) < 3:  # escopo com menos meses: o restante do roadmap fica "A definir"
        meses.append({"titulo": "A definir", "subtitulo": "A definir", "itens": ["A definir"]})
    for m, (t_, sub_, i_) in zip(meses, [(306, 307, 308), (311, 312, 313), (316, 317, 318)]):
        put(13, t_, m["titulo"]); put(13, sub_, m["subtitulo"]); put(13, i_, m["itens"])

    # A frase de encerramento é a do modelo ("Exclusiva para <cliente>").
    put(14, 329, f"Exclusiva para {d['s14']['cliente']}")


def drop_slides(prs, numbers):
    lst = prs.slides._sldIdLst
    ids = list(lst)
    for n in sorted(numbers, reverse=True):
        prs.part.drop_rel(ids[n - 1].rId)
        lst.remove(ids[n - 1])


# --------------------------------------------------------------------------
# Ajuste automático de texto ("responsivo")
#
# O PowerPoint não tem auto-layout: o texto que não cabe vaza do card ou
# sobrepõe o bloco de baixo. Aqui medimos o texto com a própria Poppins (largura
# de cada caractere da tabela abaixo e altura de linha = corpo x 1,2 x
# espaçamento) e, quando não cabe, na ordem: (1) esticamos a caixa até o limite
# do card ou do espaço livre, (2) empurramos os blocos de baixo, (3) encolhemos
# o corpo.
# --------------------------------------------------------------------------
SLIDE_W, SLIDE_H = 13.333, 7.5
SEGURANCA = 0.99    # fração da largura útil usada na quebra (folga contra arredondamento)
ALT_LINHA = 1.2     # altura de linha base; a real é corpo x 1,2 x espaçamento
TINTA = 1.0         # altura da tinta de uma linha (sem o respiro que sobra acima e abaixo)
CORPO_MIN = 0.55    # corpo nunca abaixo de 55% do original (nem de 8pt)
FOLGA_BLOCO = 0.06  # respiro entre blocos de texto, em polegadas
FOLGA_FUNDO = 0.10  # respiro do texto em relação à borda do card/retângulo
MARGEM_BASE = 0.30  # nada desce além disso (rodapé do slide)


# Avanço de cada caractere em milésimos do corpo, medido na Poppins real
# (Regular e SemiBold do Google Fonts; vale o maior dos dois, porque o modelo usa
# os dois pesos). 95 valores na ordem de código ASCII 32–126.
_ADV = (
    267, 354, 364, 887, 654, 829, 778, 195, 485, 485, 518, 683, 254, 583, 260,
    486, 646, 362, 575, 599, 661, 644, 640, 548, 643, 630, 263, 324, 584, 738,
    567, 538, 1051, 716, 643, 772, 717, 532, 530, 778, 717, 278, 570, 663, 459,
    899, 735, 786, 608, 788, 641, 609, 577, 697, 711, 1024, 686, 636, 576, 497,
    756, 496, 680, 790, 271, 678, 678, 607, 678, 620, 345, 678, 661, 278, 278,
    584, 278, 1048, 661, 640, 678, 678, 404, 545, 388, 661, 599, 844, 540, 605,
    483, 508, 309, 508, 592,
)
_ADV_ACENTOS = {"ã": 678, "ç": 607, "é": 620, "í": 290, "ó": 640, "ú": 661, "ê": 620, "ô": 640, "á": 678, "â": 678, "à": 678, "õ": 640, "ü": 661, "Ã": 716, "Ç": 772, "É": 532, "Í": 278, "Ó": 786, "Ú": 697, "Ê": 532, "Ô": 786, "Á": 716, "Â": 716, "À": 716, "Õ": 786, "Ü": 697}


def _fator(ch: str) -> float:
    """Largura do caractere em fração do corpo (medida na fonte, não estimada)."""
    o = ord(ch)
    if 32 <= o <= 126:
        return _ADV[o - 32] / 1000
    return _ADV_ACENTOS.get(ch, 620) / 1000


def _linhas(texto: str, corpo: float, largura: float) -> int:
    """Nº de linhas que o texto ocupa com quebra gulosa em `largura` (pt)."""
    total = 0
    for paragrafo in texto.split("\n"):
        n, atual = 1, 0.0
        for palavra in paragrafo.split(" "):
            larg = sum(_fator(c) for c in palavra) * corpo
            if atual and atual + _fator(" ") * corpo + larg > largura:
                n += 1
                atual = 0.0
            elif atual:
                atual += _fator(" ") * corpo
            if larg > largura:  # palavra maior que a linha: corta por caracteres
                cortes = int(larg // largura)
                n += cortes
                larg -= cortes * largura
            atual += larg
        total += n
    return total


def _caixa(shape):
    """(x, y, largura, altura) em polegadas."""
    return tuple(Emu(v).inches for v in (shape.left, shape.top, shape.width, shape.height))


def _tem_texto(shape) -> bool:
    return shape.has_text_frame and shape.text_frame.text.strip() != ""


def _corpo(shape):
    """Corpo (pt) do texto; None quando vem do layout e não dá para medir."""
    tamanhos = [r.font.size.pt for p in shape.text_frame.paragraphs for r in p.runs if r.font.size]
    if tamanhos:
        return max(tamanhos)
    for p in shape.text_frame.paragraphs:
        pPr = p._p.find(A + "pPr")
        d = pPr.find(A + "defRPr") if pPr is not None else None
        if d is not None and d.get("sz"):
            return int(d.get("sz")) / 100
    return None


def _set_corpo(shape, corpo) -> None:
    for p in shape.text_frame.paragraphs:
        for r in p.runs:
            r.font.size = Pt(corpo)


def _espacamento(shape) -> float:
    p0 = shape.text_frame.paragraphs[0]
    pPr = p0._p.find(A + "pPr")
    e = pPr.find(A + "lnSpc") if pPr is not None else None
    pct = e.find(A + "spcPct") if e is not None else None
    return int(pct.get("val")) / 100000 if pct is not None else 1.0


def _insets(shape):
    """(esq, dir, topo, base) em polegadas; padrão do PowerPoint quando ausente."""
    bp = shape.text_frame._txBody.find(A + "bodyPr")
    def get(k, padrao):
        v = bp.get(k) if bp is not None else None
        return Emu(int(v)).inches if v else padrao
    return get("lIns", 0.1), get("rIns", 0.1), get("tIns", 0.05), get("bIns", 0.05)


def _sobrepoe_x(x, w, ox, ow) -> bool:
    overlap = min(x + w, ox + ow) - max(x, ox)
    return overlap > 0.5 * min(w, ow)


def _teto(slide, shape, caixa):
    """Até onde o texto desta caixa pode descer (polegadas)."""
    x, y, w, h = caixa
    limite = SLIDE_H - MARGEM_BASE
    for o in slide.shapes:
        if o is shape:
            continue
        ox, oy, ow, oh = _caixa(o)
        if ow > 12.5 and oh > 7:  # fundo do slide inteiro
            continue
        if not _sobrepoe_x(x, w, ox, ow):
            continue
        if _tem_texto(o):
            if oy >= y + 0.02:  # bloco abaixo: não pode encostar
                limite = min(limite, oy - FOLGA_BLOCO)
        elif oy <= y + 0.02 and oy + oh >= y + h - 0.02:  # card/retângulo atrás
            limite = min(limite, oy + oh - FOLGA_FUNDO)
    return limite


def _altura_bloco(linhas: int, corpo: float, espacamento: float, insets: float) -> float:
    """Altura ocupada por um bloco de texto, em polegadas.

    Cada quebra de linha consome corpo x 1,2 x espaçamento, mas a última linha
    só ocupa a tinta (TINTA em corpo): a caixa do modelo é desenhada na medida
    da tinta, então uma linha de 52pt cabe nos 0,79" do preço. Descontar o
    respiro da última linha é o que evita encolher texto que já cabia.
    """
    return ((linhas - 1) * corpo * ALT_LINHA * espacamento + corpo * TINTA + insets * 72) / 72


def _altura_texto(shape) -> float:
    """Altura que o texto desta caixa ocupa de fato (pode ser maior que a caixa)."""
    texto = shape.text_frame.text.replace("\x0b", "\n").replace("\r", "\n")
    corpo = _corpo(shape)
    x, y, w, h = _caixa(shape)
    lI, rI, tI, bI = _insets(shape)
    if not corpo:
        return h
    largura = max((w - lI - rI) * 72 * SEGURANCA, 10)
    linhas = _linhas(texto, corpo, largura)
    return _altura_bloco(linhas, corpo, _espacamento(shape), tI + bI)


def _empurrar(slide, shape, novo_bottom) -> bool:
    """Desloca para baixo os blocos de texto que esta caixa passaria a encostar.

    Só mexe em texto flutuante (fora de card); se algum bloco sairia do slide
    ou entraria dentro de um card, devolve False — aí a caixa encolhe o corpo.
    """
    x, y, w, h = _caixa(shape)
    base = SLIDE_H - MARGEM_BASE
    alvos = []
    for o in slide.shapes:
        if o is shape or not _tem_texto(o):
            continue
        ox, oy, ow, oh = _caixa(o)
        if oy < y + 0.02:                       # bloco acima: não mexe
            continue
        if not _sobrepoe_x(x, w, ox, ow):       # outra coluna
            continue
        if oy < novo_bottom - FOLGA_BLOCO:      # estaria no caminho
            alvos.append(o)
    alvos.sort(key=lambda o: _caixa(o)[1])

    fim, movidos = novo_bottom + FOLGA_BLOCO, []
    for o in alvos:
        ox, oy, ow, oh = _caixa(o)
        if oy >= fim:  # já está abaixo do novo fim: fica onde está
            continue
        alt = max(oh, _altura_texto(o))
        novo_top = fim
        if novo_top + alt > base:               # sairia do rodapé
            return False
        # um card no caminho bloqueia o empurrão
        for q in slide.shapes:
            if _tem_texto(q):
                continue
            qx, qy, qw, qh = _caixa(q)
            if qw > 12.5 and qh > 7:
                continue
            if _sobrepoe_x(ox, ow, qx, qw) and qy < novo_top + alt and qy + qh > novo_top:
                return False
        movidos.append((o, novo_top - oy))
        fim = novo_top + alt + FOLGA_BLOCO

    if not movidos:
        return False
    for o, delta in movidos:
        o.top = o.top + Inches(delta)
    return True


def ajusta_caixa(slide, shape) -> bool:
    """Faz o texto caber: estica a caixa, empurra o de baixo ou encolhe o corpo."""
    texto = shape.text_frame.text.replace("\x0b", "\n").replace("\r", "\n")
    corpo0 = _corpo(shape)
    if not corpo0 or not texto.strip():
        return False
    x, y, w, h = _caixa(shape)
    lI, rI, tI, bI = _insets(shape)
    largura = max((w - lI - rI) * 72 * SEGURANCA, 10)
    espacamento = _espacamento(shape)
    corpo = corpo0
    minimo = max(8.0, corpo0 * CORPO_MIN)
    empurrou = mudou = False

    for _ in range(80):
        linhas = _linhas(texto, corpo, largura)
        necessaria = _altura_bloco(linhas, corpo, espacamento, tI + bI)
        disp = _teto(slide, shape, (x, y, w, h)) - (y + tI)
        if necessaria <= disp + 1e-6:
            if necessaria > h + 0.02:  # estica até onde o texto pede
                shape.height = Inches(min(necessaria, _teto(slide, shape, (x, y, w, h)) - y))
                mudou = True
            break
        if not empurrou and _empurrar(slide, shape, y + tI + necessaria):
            empurrou = True
            mudou = True
            continue
        if corpo > minimo:  # encolhe em passos de 0,5pt
            corpo = max(round(corpo - 0.5, 1), minimo)
            _set_corpo(shape, corpo)
            mudou = True
            continue
        if espacamento > 1.0:  # último recurso: aperta o entrelinha
            espacamento = max(round(espacamento - 0.1, 2), 1.0)
            for p in shape.text_frame.paragraphs:
                pPr = p._p.find(A + "pPr")
                e = pPr.find(A + "lnSpc") if pPr is not None else None
                pct = e.find(A + "spcPct") if e is not None else None
                if pct is not None:
                    pct.set("val", str(int(espacamento * 100000)))
            mudou = True
            continue
        print(f"[pipeline] slide com texto apertado: {_nome_shape(shape)} ({linhas} linhas)")
        break
    return mudou


def _nome_shape(shape) -> str:
    partes = shape.name.split(";")
    return f"id={partes[1]}" if len(partes) > 1 else shape.name


def ajusta(prs) -> None:
    """Passa final: faz todo texto caber no card, na faixa ou no espaço livre.

    Depois, uniformiza: caixas que começaram com o mesmo corpo no mesmo slide
    terminam todas com o menor corpo que alguma precisou (um card de 14pt não
    pode ficar ao lado de outro de 11pt).
    """
    ajustadas = 0
    for slide in prs.slides:
        caixas = sorted([s for s in slide.shapes if _tem_texto(s)], key=lambda s: _caixa(s)[1])
        originais = {id(s): _corpo(s) for s in caixas}
        for shape in caixas:
            if ajusta_caixa(slide, shape):
                ajustadas += 1
        grupos = {}
        for shape in caixas:
            inicial = originais[id(shape)]
            final = _corpo(shape)
            if inicial and final:
                grupos[round(inicial, 1)] = min(grupos.get(round(inicial, 1), final), final)
        for shape in caixas:
            inicial = originais[id(shape)]
            final = _corpo(shape)
            alvo = grupos.get(round(inicial, 1)) if inicial else None
            if alvo and final and final > alvo:
                _set_corpo(shape, alvo)
    if ajustadas:
        print(f"[pipeline] ajuste de texto: {ajustadas} caixa(s) adaptada(s)")


def build_pptx_bytes(conteudo, modelo=MODELO):
    """Valida o JSON do prompt 03 e devolve o PPTX pronto (bytes)."""
    validate_conteudo(conteudo)
    prs = Presentation(str(modelo))
    fill(prs, conteudo)  # antes de remover slides: `fill` numera pelo modelo
    drop_slides(prs, [10, 11])
    ajusta(prs)  # por último: todo texto já está no lugar final
    buffer = io.BytesIO()
    prs.save(buffer)
    return buffer.getvalue()


if __name__ == "__main__":
    modelo, conteudo, saida = sys.argv[1:4]
    data = json.load(open(conteudo, encoding="utf-8"))
    Path(saida).write_bytes(build_pptx_bytes(data, modelo))
    print("salvo:", saida)
