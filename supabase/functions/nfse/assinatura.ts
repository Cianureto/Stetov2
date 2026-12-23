// Certificado A1 (PFX) e assinatura XMLDSig da DPS: enveloped, C14N inclusivo, RSA-SHA256 (padrão do Sistema Nacional).
// O XML da DPS é montado por nós já na forma canônica (sem espaços, texto escapado como na C14N), então a
// canonicalização do infDPS é só acrescentar o namespace herdado; não precisa de biblioteca de XML.
import forge from "node-forge";

const C14N = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const DSIG = "http://www.w3.org/2000/09/xmldsig#";

export type Certificado = {
  chavePem: string;
  certPem: string;
  certDerB64: string;
  titular: string;
  validade: Date;
  inicio: Date;
  /** Texto do certificado onde o CNPJ do titular aparece (CN e extensões ICP-Brasil). */
  conteudo: string;
};

/** Abre o PFX (base64) com a senha. Erro claro se a senha estiver errada ou o arquivo não for A1. */
export function abrirPfx(pfxB64: string, senha: string): Certificado {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const der = forge.util.decode64(pfxB64);
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), false, senha);
  } catch {
    throw new Error("Não foi possível abrir o certificado: confira a senha e se o arquivo é o .pfx (ou .p12) do certificado A1.");
  }
  const chaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const certs = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const chave = chaves.find((b) => b.key)?.key as forge.pki.rsa.PrivateKey | undefined;
  if (!chave) throw new Error("O arquivo não tem a chave privada do certificado.");
  // O certificado do titular é o que casa com a chave (os outros são da cadeia).
  const doTitular = certs.map((b) => b.cert!).find((c) => {
    const pub = c.publicKey as forge.pki.rsa.PublicKey;
    return pub.n && pub.n.equals((chave as unknown as { n: forge.jsbn.BigInteger }).n);
  });
  if (!doTitular) throw new Error("O arquivo não tem o certificado do titular.");
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(doTitular)).getBytes();
  const cn = String(doTitular.subject.getField("CN")?.value ?? "");
  return {
    chavePem: forge.pki.privateKeyToPem(chave),
    certPem: forge.pki.certificateToPem(doTitular),
    certDerB64: forge.util.encode64(der),
    titular: cn,
    validade: doTitular.validity.notAfter,
    inicio: doTitular.validity.notBefore,
    conteudo: cn + " " + der,
  };
}

/** O certificado é desta empresa? (ICP-Brasil: o CNPJ aparece no CN "RAZAO:CNPJ" e na extensão do titular.) */
export function certificadoDoCnpj(c: Certificado, cnpj: string) {
  return c.conteudo.includes(cnpj);
}

const sha256B64 = (texto: string) => {
  const md = forge.md.sha256.create();
  md.update(texto, "utf8");
  return forge.util.encode64(md.digest().getBytes());
};

/**
 * Assina o elemento `infDPS` (ou outro com Id) do documento e põe a <Signature> como último filho da raiz.
 * `xml` precisa vir no formato que montamos: raiz com xmlns padrão, sem espaços entre as tags.
 */
export function assinar(xml: string, elemento: string, cert: Pick<Certificado, "chavePem" | "certDerB64">): string {
  const raiz = xml.match(/^<([A-Za-z]+) xmlns="([^"]+)"/);
  if (!raiz) throw new Error("XML sem raiz com namespace.");
  const [, nomeRaiz, ns] = raiz;
  const ini = xml.indexOf(`<${elemento} `);
  const fimTag = `</${elemento}>`;
  const fim = xml.indexOf(fimTag);
  if (ini < 0 || fim < 0) throw new Error(`XML sem <${elemento}>.`);
  const trecho = xml.slice(ini, fim + fimTag.length);
  const id = trecho.match(/^<[A-Za-z]+ Id="([^"]+)"/)?.[1];
  if (!id) throw new Error(`<${elemento}> sem Id.`);
  // C14N do subconjunto: o elemento ganha a declaração do namespace herdado (namespaces antes dos atributos).
  const canonico = trecho.replace(`<${elemento} `, `<${elemento} xmlns="${ns}" `);
  const digest = sha256B64(canonico);

  const signedInfo = (comNs: boolean) =>
    `<SignedInfo${comNs ? ` xmlns="${DSIG}"` : ""}>` +
    `<CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></SignatureMethod>` +
    `<Reference URI="#${id}"><Transforms>` +
    `<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform>` +
    `<Transform Algorithm="${C14N}"></Transform>` +
    `</Transforms><DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></DigestMethod>` +
    `<DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;

  const chave = forge.pki.privateKeyFromPem(cert.chavePem);
  const md = forge.md.sha256.create();
  md.update(signedInfo(true), "utf8");
  const valor = forge.util.encode64(chave.sign(md));

  const assinatura =
    `<Signature xmlns="${DSIG}">${signedInfo(false)}<SignatureValue>${valor}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${cert.certDerB64}</X509Certificate></X509Data></KeyInfo></Signature>`;
  const fechaRaiz = `</${nomeRaiz}>`;
  if (!xml.endsWith(fechaRaiz)) throw new Error("XML não termina na raiz.");
  return xml.slice(0, -fechaRaiz.length) + assinatura + fechaRaiz;
}

/** GZip + base64 (envelope da API do Sistema Nacional). */
export async function gzipB64(texto: string): Promise<string> {
  const corpo = new Blob([new TextEncoder().encode(texto)]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(corpo).arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function gunzipB64(b64: string): Promise<string> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const corpo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new TextDecoder().decode(await new Response(corpo).arrayBuffer());
}
