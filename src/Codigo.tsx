import { useEffect, useState } from "react";
import { conta } from "./api";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Spinner } from "@/components/ui/spinner";

// Só existe no "npm run teste" e na demonstração; o site de verdade não tem este valor.
const SIMULACAO = import.meta.env.MODE === "teste" || import.meta.env.MODE === "demo" ? import.meta.env.VITE_TESTE_CODIGO as string : "";

// Pede o código que acabou de ir por e-mail. Confere sozinho no sexto número.
export function Codigo({ email, pronto, trocar }: { email: string; pronto: () => void | Promise<void>; trocar: () => void }) {
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState("");
  const [conferindo, setConferindo] = useState(false);
  const [espera, setEspera] = useState(60); // o Supabase aceita um pedido por minuto

  useEffect(() => {
    if (!espera) return;
    const t = setTimeout(() => setEspera(espera - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  // Deu errado: devolve o cursor ao campo para digitar de novo.
  useEffect(() => { if (erro && !conferindo) document.getElementById("codigo")?.focus(); }, [erro, conferindo]);

  async function conferir(c: string) {
    setConferindo(true); setErro("");
    try { await conta.validar(email, c); await pronto(); }
    catch (e) { setErro((e as Error).message); setCodigo(""); }
    finally { setConferindo(false); }
  }
  async function reenviar() {
    setErro("");
    try { await conta.enviarCodigo(email); setEspera(60); }
    catch (e) { setErro((e as Error).message); }
  }

  return (
    <Field>
      <FieldLabel htmlFor="codigo">Código de 6 números</FieldLabel>
      <FieldDescription>{SIMULACAO
        ? <>Simulação: nenhum e-mail foi enviado. Digite <strong className="text-foreground">{SIMULACAO}</strong>.</>
        : <>Enviamos para <strong className="break-all text-foreground">{email.trim()}</strong>. Se não achar, olhe o spam.</>}</FieldDescription>
      <div className="flex items-center gap-3">
        <InputOTP id="codigo" maxLength={6} pattern="^[0-9]+$" autoFocus value={codigo} onChange={setCodigo}
          onComplete={conferir} disabled={conferindo} pasteTransformer={t => t.replace(/\D/g, "")}>
          <InputOTPGroup>{[0, 1, 2, 3, 4, 5].map(i => <InputOTPSlot key={i} index={i} className="h-12 w-10 text-lg sm:w-11" />)}</InputOTPGroup>
        </InputOTP>
        {conferindo && <Spinner className="size-5" />}
      </div>
      {erro && <FieldError>{erro}</FieldError>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11" disabled={espera > 0 || conferindo} onClick={reenviar}>
          {espera ? `Enviar outro em ${espera}s` : "Enviar outro código"}
        </Button>
        <Button type="button" variant="ghost" className="h-11" disabled={conferindo} onClick={trocar}>Trocar e-mail</Button>
      </div>
    </Field>
  );
}
