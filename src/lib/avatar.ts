// Fotos de perfil: ficam no bucket público "avatares" (<id do usuário>/<arquivo>.webp); o banco guarda só o caminho.
import { supabase } from "@/api/supabase";

export const BUCKET_AVATARES = "avatares";
/** Lado da foto gravada (quadrada). O dobro do maior tamanho exibido, para ficar nítida em telas retina. */
const LADO = 256;
/** Maior arquivo aceito antes de recortar (fotos de celular costumam ter 3–8 MB). */
export const MAXIMO_ORIGINAL = 15 * 1024 * 1024;

/** URL pública da foto a partir do caminho salvo no perfil (sem caminho, sem foto). */
export function urlAvatar(caminho: string | null | undefined): string | undefined {
  if (!caminho) return undefined;
  return supabase.storage.from(BUCKET_AVATARES).getPublicUrl(caminho).data.publicUrl;
}

/** Recorta o centro da imagem em quadrado, reduz para 256×256 e converte para WebP (fica com ~10–30 KB). */
export async function recortarFoto(arquivo: File): Promise<Blob> {
  if (!arquivo.type.startsWith("image/")) throw new Error("Escolha uma imagem (JPG, PNG ou WebP).");
  if (arquivo.size > MAXIMO_ORIGINAL) throw new Error("Imagem grande demais: escolha uma de até 15 MB.");
  let imagem: ImageBitmap;
  try {
    imagem = await createImageBitmap(arquivo);
  } catch {
    throw new Error("Não consegui abrir essa imagem. Tente uma foto em JPG ou PNG.");
  }
  const lado = Math.min(imagem.width, imagem.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = LADO;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Seu navegador não conseguiu preparar a foto.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(imagem, (imagem.width - lado) / 2, (imagem.height - lado) / 2, lado, lado, 0, 0, LADO, LADO);
  imagem.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", 0.86));
  if (!blob) throw new Error("Seu navegador não conseguiu preparar a foto.");
  return blob;
}
