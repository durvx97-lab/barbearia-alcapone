import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MoreHorizontalIcon } from "lucide-react";
import { toast } from "sonner";
import { api, type EstoqueDados, type ItemEstoque, type TipoEstoque } from "./api";
import { Foto } from "./Foto";
import { diaDe, diaMes, hora } from "./util";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";

const POUCO = 3; // daqui para baixo aparece "Acabando"

const JANELA: Record<TipoEstoque, { titulo: string; campo: string; botao: string }> = {
  venda: { titulo: "Registrar venda", campo: "Quantas foram vendidas", botao: "Registrar venda" },
  entrada: { titulo: "Repor estoque", campo: "Quantas chegaram", botao: "Somar ao estoque" },
  contagem: { titulo: "Contar estoque", campo: "Quantas tem agora", botao: "Salvar quantidade" },
};
const ROTULO: Record<TipoEstoque, string> = { venda: "Venda", entrada: "Reposição", contagem: "Contagem" };

export function Estoque() {
  const [dados, setDados] = useState<EstoqueDados | null>(null);
  const [erro, setErro] = useState("");
  const [acao, setAcao] = useState<{ p: ItemEstoque; tipo: TipoEstoque } | null>(null);
  const carregar = useCallback(() => api.estoque().then(d => { setDados(d); setErro(""); }, e => setErro((e as Error).message)), []);
  useEffect(() => { carregar(); }, [carregar]);

  async function parar(p: ItemEstoque) {
    try { await api.moverEstoque(p.id, "contagem", null); toast.success(`${p.nome} ficou sem controle de estoque.`); }
    catch (x) { toast.error((x as Error).message); }
    carregar();
  }

  if (!dados) return erro ? <FieldError>{erro}</FieldError> : <Skeleton className="h-96 w-full" />;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.6fr_1fr]">
      <Card>
        <CardHeader><CardTitle className="text-lg">Quantidade dos produtos</CardTitle>
          <CardDescription>Quando chega a zero, o site mostra “Esgotado”.</CardDescription></CardHeader>
        <CardContent className="grid divide-y">
          {erro && <FieldError>{erro}</FieldError>}
          {!dados.produtos.length && <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">Nenhum produto. Adicione em Ajustes, na aba Produtos.</p>}
          {dados.produtos.map(p => {
            const sem = p.estoque === null;
            return (
              <div key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <Foto src={p.imagem} nome={p.nome} className="size-14 rounded-lg" />
                <div className="grid min-w-0 flex-1 justify-items-start gap-1">
                  <p className="font-medium wrap-anywhere">{p.nome}</p>
                  {sem ? <span className="text-sm text-muted-foreground">Sem controle</span>
                    : p.estoque === 0 ? <Badge variant="destructive">Esgotado</Badge>
                    : p.estoque! <= POUCO ? <Badge variant="outline" className="border-amber-500/60 text-amber-400">Acabando</Badge> : null}
                </div>
                {!sem && <p className="w-14 text-right text-3xl font-semibold tabular-nums" aria-label={`${p.estoque} em estoque`}>{p.estoque}</p>}
                <div className="flex gap-2 max-sm:w-full max-sm:*:first:flex-1 max-sm:*:nth-2:flex-1">
                  {sem ? <Button variant="outline" className="h-10" aria-label={`Controlar ${p.nome}`} onClick={() => setAcao({ p, tipo: "contagem" })}>Controlar quantidade</Button> : <>
                    <Button variant="outline" className="h-10" disabled={p.estoque === 0} aria-label={`Vender ${p.nome}`} onClick={() => setAcao({ p, tipo: "venda" })}>Vender</Button>
                    <Button variant="outline" className="h-10" aria-label={`Repor ${p.nome}`} onClick={() => setAcao({ p, tipo: "entrada" })}>Repor</Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" className="size-10" aria-label={`Opções de ${p.nome}`}><MoreHorizontalIcon /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56 *:min-h-10">
                        <DropdownMenuItem onSelect={() => setAcao({ p, tipo: "contagem" })}>Corrigir quantidade</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => parar(p)}>Parar de controlar</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>}
                </div>
              </div>);
          })}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-lg">Últimas mudanças</CardTitle></CardHeader>
        <CardContent className="grid divide-y">
          {!dados.movimentos.length && <p className="text-muted-foreground">Nada por enquanto.</p>}
          {dados.movimentos.map(m => (
            <div key={m.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1"><p className="wrap-anywhere">{m.nome}</p>
                <p className="text-sm text-muted-foreground">{ROTULO[m.tipo]}, {diaMes(diaDe(m.quando))} às {hora(m.quando)}</p></div>
              <div className="text-right tabular-nums"><p className="font-semibold">{m.quantidade > 0 ? "+" : "−"}{Math.abs(m.quantidade)}</p>
                <p className="text-sm text-muted-foreground">ficou {m.saldo}</p></div>
            </div>))}
        </CardContent>
      </Card>
      <Dialog open={!!acao} onOpenChange={a => { if (!a) setAcao(null); }}>
        {acao && <Mover {...acao} pronto={() => { setAcao(null); carregar(); }} />}
      </Dialog>
    </div>
  );
}

function Mover({ p, tipo, pronto }: { p: ItemEstoque; tipo: TipoEstoque; pronto: () => void }) {
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const { titulo, campo, botao } = JANELA[tipo];

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const quantidade = Number(new FormData(e.currentTarget).get("quantidade"));
    setErro(""); setEnviando(true);
    try {
      const ficou = await api.moverEstoque(p.id, tipo, quantidade);
      toast.success(`${p.nome}: ${ficou} em estoque.`);
      pronto();
    } catch (x) { setErro((x as Error).message); setEnviando(false); }
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle>{titulo}</DialogTitle>
        <DialogDescription>{p.nome}{p.estoque !== null && `, ${p.estoque} em estoque`}</DialogDescription></DialogHeader>
      <form onSubmit={salvar}>
        <FieldGroup className="gap-4">
          <Field><FieldLabel htmlFor="quantidade">{campo}</FieldLabel>
            <Input id="quantidade" name="quantidade" type="number" inputMode="numeric" required step={1} min={tipo === "contagem" ? 0 : 1} max={9999}
              defaultValue={tipo === "contagem" ? p.estoque ?? "" : 1} onFocus={e => e.target.select()} className="h-11 text-lg" /></Field>
          {erro && <FieldError>{erro}</FieldError>}
          <DialogFooter><Button className="h-10" disabled={enviando}>{enviando && <Spinner />}{botao}</Button></DialogFooter>
        </FieldGroup>
      </form>
    </DialogContent>
  );
}
