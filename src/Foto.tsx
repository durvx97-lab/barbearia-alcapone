import { useState } from "react";
import { ImagePlusIcon, PackageIcon } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";

// Reduz a foto no próprio aparelho: uma de 5 MB do celular vira uns 50 KB.
export async function reduzir(arquivo: File): Promise<string> {
  const img = await createImageBitmap(arquivo).catch(() => { throw new Error("Não consegui abrir essa foto. Use uma imagem JPG ou PNG."); });
  const escala = Math.min(1, 600 / Math.max(img.width, img.height));
  const tela = document.createElement("canvas");
  tela.width = Math.max(1, Math.round(img.width * escala));
  tela.height = Math.max(1, Math.round(img.height * escala));
  const c = tela.getContext("2d")!;
  c.drawImage(img, 0, 0, tela.width, tela.height);
  const webp = tela.toDataURL("image/webp", 0.8);
  if (webp.startsWith("data:image/webp")) return webp;
  // O Safari não grava webp. O jpeg não tem transparência: põe fundo branco.
  c.globalCompositeOperation = "destination-over";
  c.fillStyle = "#fff";
  c.fillRect(0, 0, tela.width, tela.height);
  return tela.toDataURL("image/jpeg", 0.8);
}

// Mostra o produto inteiro, sem cortar, com a própria foto desfocada preenchendo as sobras.
export function Foto({ src, nome, className }: { src?: string | null; nome: string; className: string }) {
  return (
    <div className={`relative grid shrink-0 place-items-center overflow-hidden bg-muted ${className}`}>
      {src ? <>
        <img src={src} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover opacity-50 blur-xl" />
        <img src={src} alt={nome} className="absolute inset-0 size-full object-contain" />
      </> : <PackageIcon className="size-1/4 min-h-5 min-w-5 text-muted-foreground" />}
    </div>
  );
}

// Quadradinho que abre a escolha de foto (no celular, câmera ou galeria).
export function EscolherFoto({ src, nome, escolher, falhou }: { src?: string | null; nome: string; escolher: (imagem: string) => Promise<void> | void; falhou: (mensagem: string) => void }) {
  const [lendo, setLendo] = useState(false);
  return (
    <label title={src ? "Trocar foto" : "Adicionar foto"} className="relative block shrink-0 cursor-pointer rounded-lg has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
      <input type="file" accept="image/*" className="sr-only" aria-label={`${src ? "Trocar" : "Adicionar"} foto: ${nome}`} disabled={lendo}
        onChange={async e => {
          const campo = e.target, f = campo.files?.[0];
          if (!f) return;
          setLendo(true);
          try { await escolher(await reduzir(f)); } catch (x) { falhou((x as Error).message); }
          campo.value = ""; setLendo(false);
        }} />
      {src ? <Foto src={src} nome={nome} className="size-14 rounded-lg" />
        : <span className="grid size-14 place-items-center rounded-lg border border-dashed text-muted-foreground hover:bg-muted"><ImagePlusIcon className="size-5" /></span>}
      {lendo && <span className="absolute inset-0 grid place-items-center rounded-lg bg-background/70"><Spinner /></span>}
    </label>
  );
}
