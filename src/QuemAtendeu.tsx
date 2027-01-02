import { useState } from "react";
import { BellIcon } from "lucide-react";
import { toast } from "sonner";
import { api, type Dados, type Esquecido } from "./api";
import { diaDe, diaMes, hoje, hora, reais } from "./util";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const MOSTRA = 4;

// Horários que já acabaram sem ninguém dizer quem atendeu. Um toque no nome resolve.
export function Esquecidos({ lista, dados, feito }: { lista: Esquecido[]; dados: Dados; feito: () => void }) {
  const [todos, setTodos] = useState(false);
  const [enviando, setEnviando] = useState("");
  if (!lista.length) return null;

  async function fazer(e: Esquecido, acao: () => Promise<void>, texto: string) {
    setEnviando(e.id);
    try { await acao(); toast.success(texto); } catch (x) { toast.error((x as Error).message); }
    setEnviando(""); feito();
  }
  return (
    <Card className="ring-amber-500/60">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><BellIcon className="size-5 shrink-0 text-amber-400" />
          {lista.length === 1 ? "Falta dizer quem atendeu 1 cliente" : `Falta dizer quem atendeu ${lista.length} clientes`}</CardTitle>
        <CardDescription>Toque no nome de quem fez. Até lá, não entra nas vendas nem no balanço.</CardDescription>
      </CardHeader>
      <CardContent className="grid divide-y">
        {(todos ? lista : lista.slice(0, MOSTRA)).map(e => (
          <div key={e.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-48 flex-1"><p className="font-medium wrap-anywhere">{e.nome}</p>
              <p className="text-sm text-muted-foreground">{diaDe(e.inicio) === hoje() ? "Hoje" : diaMes(diaDe(e.inicio))} às {hora(e.inicio)}, {e.servicos}, {reais(e.total)}</p>
              <p className="text-sm text-muted-foreground">{e.tanto_faz ? "O cliente não escolheu profissional." : `Marcado com ${dados.profissionais.find(p => p.id === e.profissional_id)?.nome ?? "outro profissional"}.`}</p></div>
            <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1">
              {dados.profissionais.map(p => <Button key={p.id} variant="outline" className="h-10" disabled={enviando === e.id} aria-label={`${p.nome} atendeu ${e.nome}`}
                onClick={() => fazer(e, () => api.concluir(e.id, p.id), `${e.nome}: atendido por ${p.nome}.`)}>{p.nome}</Button>)}
              <Button variant="ghost" className="h-10" disabled={enviando === e.id} aria-label={`${e.nome} faltou`} onClick={() => fazer(e, () => api.status(e.id, "faltou"), "Falta registrada.")}>Faltou</Button>
            </div>
          </div>))}
        {lista.length > MOSTRA && !todos && <Button variant="ghost" className="mt-2 h-10" onClick={() => setTodos(true)}>Ver todos ({lista.length})</Button>}
      </CardContent>
    </Card>
  );
}

// Pergunta feita ao concluir pela agenda. Destaca quem estava marcado, se o cliente escolheu.
export function PerguntaQuem({ nome, sugerido, dados, aberto, fechar, escolher }: {
  nome: string; sugerido: string | null; dados: Dados; aberto: boolean; fechar: () => void; escolher: (id: string) => void;
}) {
  return (
    <Dialog open={aberto} onOpenChange={a => { if (!a) fechar(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Quem atendeu {nome}?</DialogTitle>
          <DialogDescription>{sugerido ? "Em destaque, com quem estava marcado." : "O cliente não escolheu profissional."}</DialogDescription></DialogHeader>
        <div className="grid gap-2">{dados.profissionais.map(p => <Button key={p.id} size="lg" variant={p.id === sugerido ? "default" : "outline"} onClick={() => { fechar(); escolher(p.id); }}>{p.nome}</Button>)}</div>
      </DialogContent>
    </Dialog>
  );
}
