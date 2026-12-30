// Desenha o DANFSe v2.0 (PDF da NFS-e) a partir do XML da nota. A Receita desligou a API que devolvia o PDF pronto
// (NT SE/CGNFS-e 008 v1.02, 03/08/2026): cada sistema gera o seu, no modelo do Anexo I. Medidas em centímetros, como na NT.
// Só entra o que está no XML; campo sem informação sai com "-".
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont } from "pdf-lib";
import qrcode from "qrcode-generator";
import { lerCamposDanfse, type BlocoDanfse, type DadosDanfse } from "@/lib/danfse-campos";

const CM = 72 / 2.54;
const ALTURA = 29.7;
const ESQ = 0.3;
const LARGURA = 20.4;
const COLUNAS = [0.42, 5.52, 10.62, 15.72];
const LINHA = 0.673;
const ENTRELINHA = 0.29;
const CANHOTO = 27.95;
/** Linhas de descrição que cabem na página única exigida pela NT, com todos os blocos preenchidos. */
const MAX_DESCRICAO = 18;
const PRETO = rgb(0, 0, 0);
const CINZA = rgb(0.95, 0.95, 0.95);

const AUTENTICIDADE = ["A autenticidade desta NFS-e pode ser verificada", "pela leitura deste código QR ou pela consulta da", "chave de acesso no portal nacional da NFS-e"];

/** Quebra o texto na largura (em cm); respeita as quebras de linha e parte palavra maior que a linha. */
function quebrar(texto: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const cabe = (t: string) => fonte.widthOfTextAtSize(t, tamanho) <= largura * CM;
  const linhas: string[] = [];
  for (const paragrafo of texto.split("\n")) {
    let atual = "";
    for (let palavra of paragrafo.split(/\s+/)) {
      if (cabe(atual ? `${atual} ${palavra}` : palavra)) {
        atual = atual ? `${atual} ${palavra}` : palavra;
        continue;
      }
      if (atual) linhas.push(atual);
      while (!cabe(palavra)) {
        let n = palavra.length - 1;
        while (n > 1 && !cabe(palavra.slice(0, n))) n--;
        linhas.push(palavra.slice(0, n));
        palavra = palavra.slice(n);
      }
      atual = palavra;
    }
    linhas.push(atual);
  }
  return linhas;
}

/** `logo`: PNG do logotipo oficial da NFS-e. */
export async function gerarDanfse(dados: DadosDanfse, logo: Uint8Array | ArrayBuffer): Promise<Uint8Array<ArrayBuffer>> {
  const n = lerCamposDanfse(dados);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`NFS-e ${n.numero}`);
  pdf.setProducer("Steto");
  const pagina = pdf.addPage([21 * CM, ALTURA * CM]);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  const conhecidos = new Set(normal.getCharacterSet());
  /** As fontes padrão do PDF só têm letras latinas: troca o que faltar (emoji, por exemplo) em vez de falhar. */
  const limpar = (t: string) => Array.from(t.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, " ")).map((c) => (c === "\n" || conhecidos.has(c.codePointAt(0)!) ? c : "?")).join("");

  const cor = { normal, negrito };
  function texto(t: string, x: number, y: number, tamanho: number, peso: keyof typeof cor = "normal", tinta = PRETO) {
    pagina.drawText(t, { x: x * CM, y: (ALTURA - y) * CM, size: tamanho, font: cor[peso], color: tinta });
  }
  function centro(t: string, y: number, tamanho: number, peso: keyof typeof cor = "normal", tinta = PRETO) {
    texto(t, 10.5 - cor[peso].widthOfTextAtSize(t, tamanho) / CM / 2, y, tamanho, peso, tinta);
  }
  const fundo = (x: number, y: number, larg: number, alt: number) =>
    pagina.drawRectangle({ x: x * CM, y: (ALTURA - y - alt) * CM, width: larg * CM, height: alt * CM, color: CINZA });
  const traco = (y: number) =>
    pagina.drawLine({ start: { x: ESQ * CM, y: (ALTURA - y) * CM }, end: { x: (ESQ + LARGURA) * CM, y: (ALTURA - y) * CM }, thickness: 0.5, color: PRETO });
  /** Uma linha só: o que passar da largura termina em reticências. */
  function caber(valor: string, largura: number) {
    let t = limpar(valor).replace(/\s+/g, " ").trim() || "-";
    if (normal.widthOfTextAtSize(t, 7) <= largura * CM) return t;
    while (normal.widthOfTextAtSize(`${t}...`, 7) > largura * CM) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  }

  // Marca d'água primeiro, para ficar atrás do texto.
  if (dados.cancelada) {
    const t = "CANCELADA";
    const meia = (normal.widthOfTextAtSize(t, 90) / 2) * Math.SQRT1_2;
    pagina.drawText(t, { x: 10.5 * CM - meia + 20, y: (ALTURA / 2) * CM - meia, size: 90, font: normal, color: rgb(0.65, 0.65, 0.65), rotate: degrees(45), opacity: 0.6 });
  }

  // Cabeçalho.
  fundo(ESQ, 0.3, LARGURA, 1.12);
  const imagem = await pdf.embedPng(logo);
  pagina.drawImage(imagem, { x: 0.42 * CM, y: (ALTURA - 1.2) * CM, width: 4.06 * CM, height: ((4.06 * imagem.height) / imagem.width) * CM });
  centro("DANFSe v2.0", 0.73, 9, "negrito");
  centro("Documento Auxiliar da NFS-e", 1.06, 9, "negrito");
  if (n.homologacao) centro("NFS-e SEM VALIDADE JURÍDICA", 1.38, 9, "negrito", rgb(1, 0, 0));
  texto(caber(`Município: ${n.municipioEmitente}`, 4.2), COLUNAS[3], 0.66, 8);
  texto(`Ambiente Gerador: ${n.ambienteGerador}`, COLUNAS[3], 0.92, 6);
  texto(`Tipo de Ambiente: ${n.tipoAmbiente}`, COLUNAS[3], 1.15, 6);
  traco(1.42);

  // Identificação + QR Code da consulta pública.
  const par = (rotulo: string, valor: string, coluna: number, y: number, largura = 4.95) => {
    texto(rotulo, COLUNAS[coluna], y, 7, "negrito");
    texto(caber(valor, largura), COLUNAS[coluna], y + 0.28, 7);
  };
  fundo(ESQ, 3.68, 5.09, 0.66);
  par("CHAVE DE ACESSO DA NFS-e", n.chave, 0, 1.8, 15);
  n.identificacao.forEach(([rotulo, valor], i) => par(rotulo, valor, i % 3, 2.51 + Math.floor(i / 3) * 0.715));
  const qr = qrcode(0, "M");
  qr.addData(`https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${n.chave}`);
  qr.make();
  const modulos = qr.getModuleCount();
  const lado = (1.52 * CM) / modulos;
  let caminho = "";
  for (let l = 0; l < modulos; l++) for (let c = 0; c < modulos; c++) if (qr.isDark(l, c)) caminho += `M${c} ${l}h1v1h-1z`;
  pagina.drawSvgPath(caminho, { x: 17.48 * CM, y: (ALTURA - 1.62) * CM, scale: lado, color: PRETO });
  AUTENTICIDADE.forEach((t, i) => texto(t, COLUNAS[3], 3.44 + i * 0.24, 6));

  // Blocos, de cima para baixo.
  let y = 4.36;
  function bloco(b: BlocoDanfse) {
    traco(y);
    if ("frase" in b) {
      centro(b.frase, y + 0.24, 7);
      y += 0.31;
      return;
    }
    fundo(ESQ, y + 0.02, 5.09, LINHA - 0.03);
    texto(b.titulo, COLUNAS[0], y + 0.3, 7, "negrito");
    for (const campos of b.linhas) {
      for (const [rotulo, valor, coluna, vaos = 1, destaque] of campos) {
        if (destaque) fundo(COLUNAS[coluna] - 0.12, y + 0.01, 5.1, LINHA - 0.02);
        texto(rotulo, COLUNAS[coluna], y + 0.27, 6, "negrito");
        texto(caber(valor, vaos * 5.1 - 0.15), COLUNAS[coluna], y + 0.545, 7);
      }
      y += LINHA;
    }
    if (b.descricao) {
      texto(caber(b.descricao.codigo, 20.1), COLUNAS[0], y + 0.27, 7);
      texto("Descrição do Serviço", COLUNAS[0], y + 0.67, 6, "negrito");
      let linhas = quebrar(limpar(b.descricao.servico) || "-", normal, 7, 20.1);
      if (linhas.length > MAX_DESCRICAO) linhas = [...linhas.slice(0, MAX_DESCRICAO - 1), `${linhas[MAX_DESCRICAO - 1].slice(0, 150)}...`];
      linhas.forEach((t, i) => texto(t, COLUNAS[0], y + 0.945 + i * ENTRELINHA, 7));
      y += 1.08 + (linhas.length - 1) * ENTRELINHA;
    }
    y += 0.02;
  }
  n.blocos.forEach(bloco);

  traco(y);
  texto("INFORMAÇÕES COMPLEMENTARES", COLUNAS[0], y + 0.3, 7, "negrito");
  y += 0.72;
  const totais = quebrar(limpar(n.totaisTributos), normal, 7, 20.1);
  const cabem = Math.max(0, Math.floor((CANHOTO - 0.2 - y) / ENTRELINHA) - totais.length);
  let extras = n.complementares ? quebrar(limpar(n.complementares), normal, 7, 20.1) : [];
  if (extras.length > cabem) extras = cabem ? [...extras.slice(0, cabem - 1), `${extras[cabem - 1].slice(0, 150)}...`] : [];
  [...extras, ...totais].forEach((t, i) => texto(t, COLUNAS[0], y + i * ENTRELINHA, 7));

  // Canhoto e borda da página.
  const caixa = (x: number, larg: number) =>
    pagina.drawRectangle({ x: x * CM, y: (ALTURA - CANHOTO - 0.72) * CM, width: larg * CM, height: 0.72 * CM, borderWidth: 0.5, borderColor: PRETO });
  caixa(ESQ, 5.11);
  caixa(5.41, 5.1);
  caixa(10.51, 10.19);
  texto("DATA CIENTIFICAÇÃO:", COLUNAS[0], CANHOTO + 0.27, 6, "negrito");
  texto("IDENTIFICAÇÃO E ASSINATURA", COLUNAS[1], CANHOTO + 0.27, 6, "negrito");
  texto("N° NFS-e / CHAVE NFS-e", COLUNAS[2], CANHOTO + 0.27, 6, "negrito");
  texto(`${n.numero} / ${n.chave}`, COLUNAS[2], CANHOTO + 0.545, 7);
  pagina.drawRectangle({ x: 0.18 * CM, y: 0.18 * CM, width: (21 - 0.36) * CM, height: (ALTURA - 0.36) * CM, borderWidth: 1, borderColor: PRETO });

  return new Uint8Array(await pdf.save());
}
