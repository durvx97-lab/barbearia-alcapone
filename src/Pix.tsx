import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2Icon, CopyIcon, QrCodeIcon, Undo2Icon } from "lucide-react";
import qrcode from "qrcode-generator";
import { api, PIX_FICTICIO, type Agendamento, type CobrancaPix, type Devolucao } from "./api";
import { diaDe, diaMes, hora, reais, zap } from "./util";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

const SIMULADO = import.meta.env.MODE === "demo" || import.meta.env.MODE === "teste";

function Qr({ texto }: { texto: string }) {
  const q = qrcode(0, "M");
  q.addData(texto); q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return <svg viewBox={`-4 -4 ${n + 8} ${n + 8}`} role="img" aria-label="QR Code do Pix" shapeRendering="crispEdges" className="mx-auto w-full max-w-56 rounded-lg bg-white"><path d={d} fill="#000" /></svg>;
}

// Pagamento antecipado na página do horário. O horário já está marcado, pagando ou não.
export function Pix({ a: real, mudou }: { a: Agendamento; mudou: (a: Agendamento) => void }) {
  const ficticio = PIX_FICTICIO && real.pix === undefined && real.status === "confirmado" && new Date(real.inicio) > new Date();
  const a: Agendamento = ficticio ? { ...real, pix: { estado: "oferta", valor: real.total } } : real;
  const [cobranca, setCobranca] = useState<CobrancaPix | null>(null);
  const [venceu, setVenceu] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const oferta = a.pix?.estado === "oferta";

  useEffect(() => { // confirma sozinho poucos segundos depois de pagar
    if (!cobranca || !oferta || ficticio) return;
    const t = setInterval(() => {
      setVenceu(new Date(cobranca.vence) < new Date());
      api.ver(a.codigo).then(n => { if (n && (n.pix?.estado !== "oferta" || n.status !== a.status)) mudou(n); }, () => {});
    }, 4000);
    return () => clearInterval(t);
  }, [cobranca, oferta, ficticio, a.codigo, a.status, mudou]);

  async function fazer(acao: () => Promise<void>) {
    setErro(""); setEnviando(true);
    try { await acao(); } catch (e) { setErro((e as Error).message); }
    setEnviando(false);
  }
  const gerar = () => fazer(async () => { setCobranca(ficticio ? { valor: a.total, copia: "PIX-FICTICIO-SO-PARA-VER", vence: new Date(Date.now() + 18e5).toISOString() } : await api.pix(a.codigo)); setVenceu(false); setCopiado(false); });
  // Escolheu Pix ao marcar: o QR Code já abre.
  const secao = useRef<HTMLElement>(null), abriu = useRef(false);
  useEffect(() => {
    if (location.hash !== "#pix" || !oferta || abriu.current) return;
    abriu.current = true;
    gerar().then(() => secao.current?.scrollIntoView({ block: "start" }));
  });
  async function copiar() {
    try { await navigator.clipboard.writeText(cobranca!.copia); setCopiado(true); }
    catch { setErro("Não deu para copiar. Toque no código e copie."); }
  }

  if (!a.pix) return null;
  const { estado, valor } = a.pix;
  if (estado !== "oferta") return (
    <p role="status" className="flex gap-3 rounded-lg border p-4">
      {estado === "pago" ? <CheckCircle2Icon className="mt-1 size-4 shrink-0 text-green-500" /> : <Undo2Icon className="mt-1 size-4 shrink-0" />}
      <span>{estado === "pago" ? <><strong>Pago pelo Pix: {reais(valor)}.</strong> Não precisa pagar na barbearia.</>
        : estado === "devolver" ? `A barbearia vai devolver os ${reais(valor)} que você pagou pelo Pix.`
        : `Os ${reais(valor)} que você pagou pelo Pix foram devolvidos.`}</span>
    </p>
  );
  return (
    <section ref={secao} aria-label="Pagamento antecipado" className="scroll-mt-4 grid grid-cols-1 gap-4 rounded-lg border p-4">
      <div>
        <h2 className="font-semibold">{a.pix.desconto ? `Pague agora e ganhe ${a.pix.desconto}% de desconto` : "Quer deixar pago?"}</h2>
        <p className="text-lg tabular-nums">{valor < a.total && <s className="mr-2 text-base text-muted-foreground">{reais(a.total)}</s>}<strong>{reais(valor)}</strong> no Pix</p>
        <p className="text-sm text-muted-foreground">É opcional. Seu horário já está marcado, e você pode pagar na barbearia. Se cancelar, devolvemos o valor.</p>
      </div>
      {!cobranca || venceu ? <>
        {venceu && <p className="text-sm">Este código venceu. Gere outro.</p>}
        <Button size="lg" variant="outline" onClick={gerar} disabled={enviando}>{enviando ? <Spinner /> : <QrCodeIcon />}Pagar com Pix</Button>
      </> : <>
        <Qr texto={cobranca.copia} />
        <Input readOnly aria-label="Pix copia e cola" className="h-11" value={cobranca.copia} onFocus={e => e.target.select()} />
        <Button size="lg" variant="outline" onClick={copiar}>{copiado ? <CheckCircle2Icon /> : <CopyIcon />}{copiado ? "Copiado" : "Copiar código Pix"}</Button>
        {ficticio ? <p className="text-center text-sm text-muted-foreground">QR Code fictício, só para ver. Ele não cobra nada.</p>
        : <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><Spinner />Esperando o pagamento. Vale até {hora(cobranca.vence)}.</p>}
        {SIMULADO && <Button size="lg" variant="secondary" disabled={enviando} onClick={() => fazer(async () => { await api.simularPix(a.codigo); mudou((await api.ver(a.codigo))!); })}>Simular pagamento</Button>}
      </>}
      {erro && <FieldError>{erro}</FieldError>}
    </section>
  );
}

// Para o dono ver como fica. O código é fictício e não leva a lugar nenhum.
export function PreviaPix() {
  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Como o cliente vê</CardTitle><CardDescription>QR Code fictício, só para ver. Se alguém ler, o banco dá erro e nada é cobrado.</CardDescription></CardHeader>
      <CardContent className="grid grid-cols-1 gap-4">
        <div><p className="font-semibold">Quer deixar pago?</p>
          <p className="text-lg tabular-nums"><strong>{reais(4000)}</strong> no Pix</p></div>
        <Qr texto="EXEMPLO-FICTICIO-NAO-PAGUE-BARBEARIA-ALCAPONE" />
      </CardContent>
    </Card>
  );
}

// Para gerente e dono: pagamentos de horários cancelados. A devolução é feita no aplicativo do provedor.
export function Devolucoes({ versao }: { versao: number }) {
  const [lista, setLista] = useState<Devolucao[]>([]);
  const [enviando, setEnviando] = useState(false);
  const buscar = useCallback(() => api.pixDevolver().then(setLista, () => {}), []);
  useEffect(() => {
    buscar();
    const t = setInterval(buscar, 60000);
    return () => clearInterval(t);
  }, [buscar, versao]);
  if (!lista.length) return null;
  async function pronto(d: Devolucao) {
    setEnviando(true);
    try { await api.pixDevolvido(d.id); toast.success("Devolução registrada."); } catch (e) { toast.error((e as Error).message); }
    await buscar(); setEnviando(false);
  }
  return (
    <Card className="ring-amber-500/60">
      <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Undo2Icon className="size-5 shrink-0 text-amber-400" />Pix para devolver</CardTitle>
        <CardDescription>Devolva pelo aplicativo onde o Pix caiu e depois marque aqui.</CardDescription></CardHeader>
      <CardContent className="grid divide-y">{lista.map(d => (
        <div key={d.id} className="flex flex-wrap items-center gap-3 py-3">
          <div className="min-w-48 flex-1"><p className="font-medium wrap-anywhere">{d.nome}, {reais(d.valor)}</p>
            <p className="text-sm text-muted-foreground">{d.cancelado ? "Cancelou o horário de" : "Pagou duas vezes o horário de"} {diaMes(diaDe(d.inicio))} às {hora(d.inicio)}</p></div>
          {d.telefone && <Button variant="ghost" className="h-10" asChild><a target="_blank" rel="noopener" href={zap(`Olá, ${d.nome}! Aqui é da Barbearia Alcapone, sobre a devolução do seu Pix de ${reais(d.valor)}.`, "55" + d.telefone)}>WhatsApp</a></Button>}
          <Button variant="outline" className="h-10" disabled={enviando} onClick={() => pronto(d)}>Já devolvi</Button>
        </div>))}</CardContent>
    </Card>
  );
}
