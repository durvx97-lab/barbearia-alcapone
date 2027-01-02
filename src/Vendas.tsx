import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { api, type Registro, type TipoVenda, type VendasDia } from "./api";
import { diaMes, hoje, hora, NOMES, reais, semana, somar } from "./util";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const msg = (e: unknown) => (e as Error).message;
export const nomeDia = (dia: string) => `${dia === hoje() ? "Hoje" : NOMES[semana(dia)]}, ${diaMes(dia)}`;

// Setas para andar entre dias, semanas ou meses. Não passa de hoje.
export function Navegar({ texto, voltar, avancar, children }: { texto: string; voltar: () => void; avancar?: () => void; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" className="size-10" aria-label="Anterior" onClick={voltar}><ChevronLeftIcon /></Button>
      <p className="min-w-36 text-center font-medium" aria-live="polite">{texto}</p>
      <Button variant="outline" className="size-10" aria-label="Próximo" disabled={!avancar} onClick={avancar}><ChevronRightIcon /></Button>
      {children}
    </div>
  );
}

export function Numero({ titulo, valor, nota, className }: { titulo: string; valor: string; nota?: string; className?: string }) {
  return (
    <Card size="sm" className={className}><CardHeader><CardDescription>{titulo}</CardDescription>
      <CardTitle className="text-2xl! font-semibold tabular-nums">{valor}</CardTitle>
      {nota && <p className="text-sm text-muted-foreground">{nota}</p>}</CardHeader></Card>
  );
}

export function Vendas({ dia, setDia }: { dia: string; setDia: (d: string) => void }) {
  const [dados, setDados] = useState<VendasDia | null>(null);
  const [erro, setErro] = useState("");
  const [apagar, setApagar] = useState<Registro | null>(null);
  const [versao, setVersao] = useState(0);
  const atualizar = useCallback(() => setVersao(v => v + 1), []);

  useEffect(() => { setDados(null); }, [dia]);
  useEffect(() => {
    let vale = true;
    api.vendas(dia).then(d => { if (vale) { setDados(d); setErro(""); } }, e => { if (vale) setErro(msg(e)); });
    return () => { vale = false; };
  }, [dia, versao]);

  async function fazer(acao: () => Promise<unknown>, feito: string) {
    try { await acao(); toast.success(feito); } catch (e) { toast.error(msg(e)); }
    atualizar();
  }
  const soma = (t: TipoVenda) => dados!.registros.filter(r => r.tipo === t).reduce((s, r) => s + r.total, 0);

  return (
    <div className="grid gap-6">
      <Navegar texto={nomeDia(dia)} voltar={() => setDia(somar(dia, -1))} avancar={dia < hoje() ? () => setDia(somar(dia, 1)) : undefined}>
        <Registrar dia={dia} pronto={atualizar} />
      </Navegar>
      {erro && <FieldError>{erro}</FieldError>}
      {!dados ? !erro && <Skeleton className="h-80 w-full" /> : <>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          <Numero titulo="Total do dia" valor={reais(soma("servico") + soma("produto"))} className="max-md:col-span-2" />
          <Numero titulo="Serviços" valor={reais(soma("servico"))} />
          <Numero titulo="Produtos" valor={reais(soma("produto"))} />
        </div>
        {dados.pendentes.length > 0 && <Card>
          <CardHeader><CardTitle className="text-lg">Foram atendidos?</CardTitle>
            <CardDescription>Estes horários já passaram. Só entram na conta quando você conclui.</CardDescription></CardHeader>
          <CardContent className="grid divide-y">
            {dados.pendentes.map(p => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-40 flex-1"><p className="font-medium wrap-anywhere">{p.nome}</p>
                  <p className="text-sm text-muted-foreground">{hora(p.inicio)}, {p.servicos}, {reais(p.total)}</p></div>
                <div className="flex gap-2 max-sm:w-full max-sm:*:flex-1"><Button variant="outline" className="h-10" aria-label={`Concluir ${p.nome}`} onClick={() => fazer(() => api.status(p.id, "concluido"), "Atendimento concluído.")}>Concluir</Button>
                <Button variant="ghost" className="h-10" aria-label={`${p.nome} faltou`} onClick={() => fazer(() => api.status(p.id, "faltou"), "Falta registrada.")}>Faltou</Button></div>
              </div>))}
          </CardContent>
        </Card>}
        <Card>
          <CardHeader><CardTitle className="text-lg">Registros do dia</CardTitle>
            <CardDescription>Horário concluído na agenda entra aqui sozinho.</CardDescription></CardHeader>
          <CardContent className="grid divide-y">
            {!dados.registros.length && <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">Nada registrado neste dia.</p>}
            {dados.registros.map((r, i) => (
              <div key={r.id ?? `a${i}`} className="flex min-h-14 items-center gap-3 py-2">
                <div className="min-w-0 flex-1"><p className="font-medium wrap-anywhere">{r.quantidade > 1 && `${r.quantidade}× `}{r.nome}</p>
                  <p className="text-sm text-muted-foreground">{r.tipo === "produto" ? "Produto" : "Serviço"}, {r.cliente ? `${hora(r.quando)}, ${r.cliente}` : hora(r.quando)}</p></div>
                <span className="font-semibold tabular-nums">{reais(r.total)}</span>
                {r.id !== null ? <Button variant="ghost" className="size-10 text-muted-foreground" aria-label={`Apagar ${r.nome}`} title="Apagar" onClick={() => setApagar(r)}><Trash2Icon /></Button>
                  : <span className="w-10" />}
              </div>))}
          </CardContent>
        </Card>
      </>}
      <AlertDialog open={!!apagar} onOpenChange={a => { if (!a) setApagar(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar este registro?</AlertDialogTitle>
            <AlertDialogDescription>{apagar?.nome}, {apagar && reais(apagar.total)}. {apagar?.tipo === "produto" && "Se saiu do estoque, a quantidade volta."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Manter</AlertDialogCancel>
            <AlertDialogAction className="h-10" onClick={() => { const id = apagar!.id!; fazer(() => api.removerVenda(id), "Registro apagado."); }}>Sim, apagar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type Opcao = { id: string; nome: string; preco: number };

function Registrar({ dia, pronto }: { dia: string; pronto: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [tipo, setTipo] = useState<TipoVenda>("servico");
  const [listas, setListas] = useState<Record<TipoVenda, Opcao[]> | null>(null);
  const [item, setItem] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  function abrir(a: boolean) {
    setAberto(a);
    if (!a) return;
    setErro(""); setItem(""); setQuantidade("1");
    Promise.all([api.servicos(), api.produtos()]).then(
      ([servico, p]) => setListas({ servico, produto: p.map(x => ({ id: String(x.id), nome: x.nome, preco: x.preco })) }), e => setErro(msg(e)));
  }
  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!item) { setErro(tipo === "servico" ? "Escolha o serviço." : "Escolha o produto."); return; }
    setErro(""); setEnviando(true);
    try { await api.registrar(tipo, item, Number(quantidade), dia); setAberto(false); toast.success("Registrado."); pronto(); }
    catch (x) { setErro(msg(x)); }
    setEnviando(false);
  }
  const escolhido = listas?.[tipo].find(o => o.id === item);

  return (
    <Dialog open={aberto} onOpenChange={abrir}>
      <DialogTrigger asChild><Button className="h-10 max-sm:w-full sm:ml-auto"><PlusIcon />Registrar</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Registrar em {nomeDia(dia).toLowerCase()}</DialogTitle>
          <DialogDescription>Para vendas e para quem chegou sem marcar.</DialogDescription></DialogHeader>
        <form onSubmit={salvar}>
          <FieldGroup className="gap-4">
            <Tabs value={tipo} onValueChange={t => { setTipo(t as TipoVenda); setItem(""); setErro(""); }}>
              <TabsList className="h-auto! w-full"><TabsTrigger value="servico" className="min-h-10">Serviço</TabsTrigger><TabsTrigger value="produto" className="min-h-10">Produto</TabsTrigger></TabsList>
            </Tabs>
            <Field><FieldLabel htmlFor="item">{tipo === "servico" ? "Qual serviço" : "Qual produto"}</FieldLabel>
              <Select key={tipo} value={item} onValueChange={setItem} disabled={!listas}><SelectTrigger id="item" className="h-11! w-full"><SelectValue placeholder="Escolher" /></SelectTrigger>
                <SelectContent>{listas?.[tipo].map(o => <SelectItem key={o.id} value={o.id} className="min-h-10">{o.nome}, {reais(o.preco)}</SelectItem>)}</SelectContent></Select></Field>
            <Field><FieldLabel htmlFor="quantos">Quantidade</FieldLabel>
              <Input id="quantos" type="number" inputMode="numeric" required min={1} max={9999} step={1} value={quantidade} onChange={e => setQuantidade(e.target.value)} onFocus={e => e.target.select()} className="h-11" /></Field>
            {erro && <FieldError>{erro}</FieldError>}
            <DialogFooter className="items-center">
              {escolhido && Number(quantidade) > 0 && <p className="mr-auto text-lg font-semibold tabular-nums">{reais(escolhido.preco * Number(quantidade))}</p>}
              <Button className="h-10" disabled={enviando || !listas}>{enviando && <Spinner />}Registrar</Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}
