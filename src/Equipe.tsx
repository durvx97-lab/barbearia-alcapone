import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { api, type Acesso, type Nivel } from "./api";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";

const msg = (e: unknown) => (e as Error).message;
export const NIVEIS: Record<Nivel, { nome: string; pode: string }> = {
  3: { nome: "Dono", pode: "Tudo, inclusive preços, produtos, funcionamento e esta tela." },
  2: { nome: "Gerente", pode: "Agenda, vendas com desconto, editar e apagar vendas, estoque e balanço." },
  1: { nome: "Funcionário", pode: "Agenda e registrar vendas. Não dá desconto, não edita e não apaga." },
};
const ORDEM: Nivel[] = [3, 2, 1];

function EscolherNivel({ id, nivel, mudar, rotulo }: { id?: string; nivel: Nivel; mudar: (n: Nivel) => void; rotulo?: string }) {
  return (
    <Select value={String(nivel)} onValueChange={v => mudar(Number(v) as Nivel)}>
      <SelectTrigger id={id} aria-label={rotulo} className={`h-10! ${id ? "w-full" : "w-40"}`}><SelectValue /></SelectTrigger>
      <SelectContent>{ORDEM.map(n => <SelectItem key={n} value={String(n)} className="min-h-10">{NIVEIS[n].nome}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function Equipe() {
  const [lista, setLista] = useState<Acesso[] | null>(null);
  const [erro, setErro] = useState("");
  const [tirar, setTirar] = useState<Acesso | null>(null);
  const carregar = useCallback(() => api.equipe().then(l => { setLista(l); setErro(""); }, e => setErro(msg(e))), []);
  useEffect(() => { carregar(); }, [carregar]);

  async function fazer(acao: () => Promise<void>, feito: string, eu: boolean) {
    try {
      await acao();
      if (eu) { location.reload(); return; } // o próprio acesso mudou: o painel se refaz
      toast.success(feito);
    } catch (e) { toast.error(msg(e)); }
    carregar();
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.6fr_1fr]">
      <Card>
        <CardHeader><CardTitle className="text-lg">Quem tem acesso</CardTitle><CardDescription>Cada pessoa entra com o próprio e-mail e senha.</CardDescription>
          <CardAction><Adicionar pronto={carregar} /></CardAction></CardHeader>
        <CardContent className="grid divide-y">
          {erro && <FieldError>{erro}</FieldError>}
          {!lista ? !erro && <Skeleton className="h-40 w-full" /> : lista.map(a => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 py-3">
              <p className="min-w-48 flex-1 font-medium wrap-anywhere">{a.email} {a.eu && <Badge variant="secondary">Você</Badge>}</p>
              <EscolherNivel nivel={a.nivel} rotulo={`Acesso de ${a.email}`} mudar={n => fazer(() => api.salvarAcesso(a.email, n), "Acesso mudado.", a.eu)} />
              <Button variant="ghost" className="size-10 text-muted-foreground" aria-label={`Tirar o acesso de ${a.email}`} title="Tirar acesso" onClick={() => setTirar(a)}><Trash2Icon /></Button>
            </div>))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-lg">O que cada um pode</CardTitle></CardHeader>
        <CardContent><dl className="grid gap-4">{ORDEM.map(n => <div key={n}><dt className="font-medium">{NIVEIS[n].nome}</dt><dd className="text-muted-foreground">{NIVEIS[n].pode}</dd></div>)}</dl></CardContent>
      </Card>
      <AlertDialog open={!!tirar} onOpenChange={a => { if (!a) setTirar(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tirar o acesso de {tirar?.email}?</AlertDialogTitle>
            <AlertDialogDescription>{tirar?.eu ? "É a sua conta: você sai do painel na hora." : "A pessoa não entra mais no painel. As vendas dela continuam."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Manter</AlertDialogCancel>
            <AlertDialogAction className="h-10" onClick={() => { const a = tirar!; fazer(() => api.removerAcesso(a.id), "Acesso retirado.", a.eu); }}>Sim, tirar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Adicionar({ pronto }: { pronto: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [nivel, setNivel] = useState<Nivel>(1);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email"));
    setErro(""); setEnviando(true);
    try { await api.salvarAcesso(email, nivel); setAberto(false); toast.success("Acesso liberado."); pronto(); }
    catch (x) { setErro(msg(x)); }
    setEnviando(false);
  }

  return (
    <Dialog open={aberto} onOpenChange={a => { setAberto(a); setErro(""); setNivel(1); }}>
      <DialogTrigger asChild><Button variant="outline" className="h-10"><PlusIcon />Adicionar</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Dar acesso</DialogTitle><DialogDescription>A conta da pessoa precisa já existir no Supabase.</DialogDescription></DialogHeader>
        <form onSubmit={salvar}>
          <FieldGroup className="gap-4">
            <Field><FieldLabel htmlFor="acesso-email">E-mail da pessoa</FieldLabel><Input id="acesso-email" name="email" type="email" required autoComplete="off" className="h-11" /></Field>
            <Field><FieldLabel htmlFor="acesso-nivel">Nível</FieldLabel><EscolherNivel id="acesso-nivel" nivel={nivel} mudar={setNivel} />
              <FieldDescription>{NIVEIS[nivel].pode}</FieldDescription></Field>
            {erro && <FieldError>{erro}</FieldError>}
            <DialogFooter><Button className="h-10" disabled={enviando}>{enviando && <Spinner />}Dar acesso</Button></DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
