import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ptBR } from "react-day-picker/locale/pt-BR";
import {
  CalendarDaysIcon, CalendarOffIcon, CalendarPlusIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon,
  ExternalLinkIcon, LogOutIcon, MessageCircleIcon, MoreHorizontalIcon, PackageIcon, PieChartIcon, PlusIcon, ReceiptIcon, SettingsIcon, Trash2Icon, UndoIcon, UsersIcon, UserXIcon, XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { api, supabase, type Cliente, type Dados, type Dia, type Esquecido, type Expediente, type Nivel, type ProdutoPainel, type ServicoPainel, type Status } from "./api";
import { Balanco } from "./Balanco";
import { Equipe, NIVEIS } from "./Equipe";
import { Estoque } from "./Estoque";
import { EscolherFoto } from "./Foto";
import { Devolucoes, PreviaPix } from "./Pix";
import { Esquecidos, PerguntaQuem } from "./QuemAtendeu";
import { Reserva } from "./Reserva";
import { dateDia, diaDate, diaDe, diaMes, hoje, hora, NOMES, reais, rota, semana, somar, zap } from "./util";
import { Vendas } from "./Vendas";
import { Logo } from "@/components/logo";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";

// Só na demonstração: deixa o acesso da equipe já preenchido.
const DEMO = import.meta.env.MODE === "demo";

const msg = (e: unknown) => (e as Error).message;

export default function Painel() {
  const [acesso, setAcesso] = useState<"vendo" | "fora" | "negado" | "dentro">("vendo");
  const [email, setEmail] = useState("");
  const [nivel, setNivel] = useState<Nivel>(1);
  const [emailDemo, setEmailDemo] = useState(import.meta.env.VITE_DEMO_EMAIL as string | undefined);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const conferir = useCallback(async () => {
    if (!supabase) { setErro("O site ainda não está ligado ao Supabase. Preencha o arquivo .env.local."); setAcesso("fora"); return; }
    const { data } = await supabase.auth.getSession();
    if (!data.session) { setAcesso("fora"); return; }
    setEmail(data.session.user.email ?? "");
    try {
      if (await api.ehEquipe()) {
        setNivel(await api.nivel());
        setAcesso("dentro");
      }
      else if (DEMO) { await supabase.auth.signOut(); setAcesso("fora"); }
      else setAcesso("negado");
    }
    catch (e) { setErro(msg(e)); setAcesso("fora"); }
  }, []);
  useEffect(() => { conferir(); }, [conferir]);

  async function entrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const f = new FormData(e.currentTarget);
    setErro(""); setEnviando(true);
    const { error } = await supabase.auth.signInWithPassword({ email: String(f.get("email")).trim(), password: String(f.get("senha")) });
    if (error) setErro(error.code === "invalid_credentials" ? "E-mail ou senha não conferem." : "Não deu para entrar. Tente de novo.");
    else await conferir();
    setEnviando(false);
  }
  const sair = async () => { await supabase?.auth.signOut(); setAcesso("fora"); };

  if (acesso === "dentro") return <TooltipProvider><Dentro email={email} nivel={nivel} sair={sair} /><Toaster position="top-center" /></TooltipProvider>;
  if (acesso === "vendo") return <div className="grid min-h-svh place-items-center"><Spinner className="size-6" /></div>;
  return (
    <div className="grid min-h-svh place-items-center p-4 md:p-10">
      <Card className="w-full max-w-sm overflow-hidden p-0 md:max-w-3xl">
        <CardContent className="grid p-0 md:grid-cols-2">
          {acesso === "negado" ? (
            <div className="grid content-center gap-4 p-8">
              <h1 className="text-2xl font-semibold">Sem acesso</h1>
              <p className="text-muted-foreground">A conta {email} não está na lista da equipe.</p>
              <Button variant="outline" size="lg" onClick={sair}>Entrar com outra conta</Button>
            </div>
          ) : (
            <form className="p-6 md:p-8" onSubmit={entrar}>
              <FieldGroup>
                <div>
                  <h1 className="text-2xl font-semibold">Área da equipe</h1>
                  <p className="text-muted-foreground">{DEMO ? "Acesso de demonstração já preenchido. É só entrar." : "Entre para ver a agenda."}</p>
                </div>
                {DEMO && <Field><FieldLabel htmlFor="papel">Entrar como</FieldLabel>
                  <Select value={emailDemo} onValueChange={setEmailDemo}><SelectTrigger id="papel" className="h-11! w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{([["equipe", 3], ["gerente", 2], ["funcionario", 1]] as const).map(([n, v]) => <SelectItem key={n} value={`${n}@teste.local`} className="min-h-10">{NIVEIS[v].nome}</SelectItem>)}</SelectContent></Select></Field>}
                <Field><FieldLabel htmlFor="email">E-mail</FieldLabel>
                  <Input key={emailDemo} id="email" name="email" type="email" autoComplete="username" defaultValue={DEMO ? emailDemo : undefined} required className="h-11" /></Field>
                <Field><FieldLabel htmlFor="senha">Senha</FieldLabel>
                  <Input id="senha" name="senha" type="password" autoComplete="current-password" defaultValue={DEMO ? import.meta.env.VITE_DEMO_SENHA : undefined} required className="h-11" /></Field>
                {erro && <FieldError>{erro}</FieldError>}
                <Button size="lg" disabled={enviando}>{enviando && <Spinner />}Entrar</Button>
                <Button variant="ghost" asChild><a href={rota("")}>Voltar ao site</a></Button>
              </FieldGroup>
            </form>
          )}
          <div className="hidden place-items-center bg-black p-8 md:grid"><Logo className="w-full max-w-64" /></div>
        </CardContent>
      </Card>
    </div>
  );
}

const TELAS = {
  agenda: { nivel: 1, nome: "Agenda", icone: CalendarDaysIcon },
  marcar: { nivel: 1, nome: "Novo horário", icone: CalendarPlusIcon },
  vendas: { nivel: 1, nome: "Vendas", icone: ReceiptIcon },
  balanco: { nivel: 2, nome: "Balanço", icone: PieChartIcon },
  estoque: { nivel: 2, nome: "Estoque", icone: PackageIcon },
  equipe: { nivel: 3, nome: "Equipe", icone: UsersIcon },
  ajustes: { nivel: 3, nome: "Ajustes", icone: SettingsIcon },
};
type Tela = keyof typeof TELAS;

function Lateral({ tela, avisos, nivel, ir, email, sair }: { tela: Tela; avisos: number; nivel: Nivel; ir: (t: Tela) => void; email: string; sair: () => void }) {
  const { setOpenMobile } = useSidebar();
  return (
    <Sidebar>
      <SidebarHeader>
        <div className="flex items-center gap-3 p-2 font-semibold"><Logo className="size-10" />Barbearia Alcapone</div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup><SidebarGroupContent><SidebarMenu>
          {(Object.keys(TELAS) as Tela[]).filter(t => TELAS[t].nivel <= nivel).map(t => {
            const { nome, icone: Icone } = TELAS[t];
            return <SidebarMenuItem key={t}>
              <SidebarMenuButton size="lg" className="h-11 text-base" isActive={t === tela} onClick={() => { ir(t); setOpenMobile(false); }}><Icone />{nome}
                {t === "agenda" && avisos > 0 && <Badge className="ml-auto bg-amber-400 text-black" aria-label={`${avisos} sem dizer quem atendeu`}>{avisos}</Badge>}</SidebarMenuButton>
            </SidebarMenuItem>;
          })}
        </SidebarMenu></SidebarGroupContent></SidebarGroup>
      </SidebarContent>
      <SidebarFooter><SidebarMenu>
        <SidebarMenuItem><SidebarMenuButton className="h-11" asChild><a href={rota("")} target="_blank" rel="noopener"><ExternalLinkIcon />Ver o site</a></SidebarMenuButton></SidebarMenuItem>
        <SidebarMenuItem><SidebarMenuButton className="h-11" onClick={sair}><LogOutIcon /><span className="truncate">Sair de {email} ({NIVEIS[nivel].nome.toLowerCase()})</span></SidebarMenuButton></SidebarMenuItem>
      </SidebarMenu></SidebarFooter>
    </Sidebar>
  );
}

function Dentro({ email, nivel, sair }: { email: string; nivel: Nivel; sair: () => void }) {
  const [tela, setTela] = useState<Tela>("agenda");
  const [dados, setDados] = useState<Dados | null>(null);
  const [dia, setDia] = useState(hoje());
  const [prof, setProf] = useState("todos"); // filtro de Vendas e Balanço
  const [diaVendas, setDiaVendas] = useState(hoje());
  const [erro, setErro] = useState("");

  const [esquecidos, setEsquecidos] = useState<Esquecido[]>([]);
  const [versao, setVersao] = useState(0); // muda quando alguém diz quem atendeu

  const carregar = useCallback(() => api.dados().then(setDados, e => setErro(msg(e))), []);
  useEffect(() => { carregar(); }, [carregar]);
  // O aviso aparece sozinho pouco depois de cada horário acabar.
  const lembrar = useCallback(() => api.esquecidos().then(setEsquecidos, () => {}), []);
  useEffect(() => {
    lembrar();
    const t = setInterval(lembrar, 60000);
    return () => clearInterval(t);
  }, [lembrar, tela, versao]);
  const aviso = dados && <Esquecidos lista={esquecidos} dados={dados} feito={() => setVersao(v => v + 1)} />;

  return (
    <SidebarProvider>
      <Lateral tela={tela} avisos={esquecidos.length} nivel={nivel} ir={t => { if (t === "vendas") setDiaVendas(hoje()); setTela(t); }} email={email} sair={sair} />
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger className="size-10" />
          <h1 className="font-semibold">{TELAS[tela].nome}</h1>
        </header>
        <div className="mx-auto w-full max-w-6xl p-4 md:p-6">
          {!dados ? erro ? <FieldError>{erro}</FieldError> : <Skeleton className="h-96 w-full" />
          : tela === "agenda" ? <Agenda aviso={aviso} versaoAviso={versao} mudou={lembrar} nivel={nivel} dados={dados} dia={dia} setDia={setDia} />
          : tela === "marcar" ? <Reserva equipe dados={dados} pronto={a => {
              toast.success(`${a.nome} marcado com ${a.profissional}.`); setDia(diaDe(a.inicio)); setTela("agenda");
            }} />
          : tela === "vendas" ? <Vendas aviso={aviso} versaoAviso={versao} nivel={nivel} dados={dados} prof={prof} setProf={setProf} dia={diaVendas} setDia={setDiaVendas} />
          : tela === "balanco" ? <Balanco dados={dados} prof={prof} setProf={setProf} verDia={d => { setDiaVendas(d); setTela("vendas"); }} />
          : tela === "estoque" ? <Estoque />
          : tela === "equipe" ? <Equipe />
          : <Ajustes dados={dados} salvo={carregar} />}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function Agenda({ aviso, versaoAviso, mudou, nivel, dados, dia, setDia }: { aviso: ReactNode; versaoAviso: number; mudou: () => void; nivel: Nivel; dados: Dados; dia: string; setDia: (d: string) => void }) {
  const [lista, setLista] = useState<Dia | null>(null);
  const [erro, setErro] = useState("");
  const [versao, setVersao] = useState(0);
  const [calendario, setCalendario] = useState(false);
  const atualizar = () => setVersao(v => v + 1);

  useEffect(() => { setLista(null); }, [dia]);
  useEffect(() => {
    let vale = true;
    const buscar = () => api.dia(dia).then(
      l => { if (vale) { setLista(l); setErro(""); } }, e => { if (vale) setErro(msg(e)); });
    buscar();
    const t = setInterval(buscar, 30000); // horários novos do site aparecem sozinhos
    return () => { vale = false; clearInterval(t); };
  }, [dia, versao, versaoAviso]);

  async function fazer(acao: () => Promise<unknown>, feito: string) {
    try { await acao(); toast.success(feito); } catch (e) { toast.error(msg(e)); }
    atualizar(); mudou();
  }

  const valem = lista?.agendamentos.filter(a => a.status === "confirmado" || a.status === "concluido") ?? [];
  const proximo = lista?.agendamentos.find(a => a.status === "confirmado" && new Date(a.inicio) > new Date());
  const numeros: [string, string][] = [
    ["Clientes", String(valem.length)],
    ["Valor do dia", reais(valem.reduce((t, a) => t + (a.pago ?? a.total), 0))],
    ["Próximo", proximo ? `${hora(proximo.inicio)}, ${proximo.nome}` : "Ninguém"],
  ];

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" className="size-10" aria-label="Dia anterior" onClick={() => setDia(somar(dia, -1))}><ChevronLeftIcon /></Button>
        <Popover open={calendario} onOpenChange={setCalendario}>
          <PopoverTrigger asChild><Button variant="outline" className="h-10 min-w-40"><CalendarDaysIcon />{dia === hoje() ? "Hoje" : NOMES[semana(dia)]}, {diaMes(dia)}</Button></PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="single" required locale={ptBR} selected={diaDate(dia)} defaultMonth={diaDate(dia)} today={diaDate(hoje())}
              className="[--cell-size:--spacing(9)]" onSelect={d => { setDia(dateDia(d)); setCalendario(false); }} />
          </PopoverContent>
        </Popover>
        <Button variant="outline" className="size-10" aria-label="Próximo dia" onClick={() => setDia(somar(dia, 1))}><ChevronRightIcon /></Button>
        {dia !== hoje() && <Button variant="ghost" className="h-10" onClick={() => setDia(hoje())}>Hoje</Button>}
        <Folga dados={dados} dia={dia} salvo={atualizar} />
      </div>
      {aviso}
      {nivel >= 2 && dados.pix && <Devolucoes versao={versao} />}
      {erro && <FieldError>{erro}</FieldError>}
      {!lista ? !erro && <Skeleton className="h-80 w-full" /> : <>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {numeros.map(([t, v], i) => (
            <Card key={t} size="sm" className={i === 2 ? "max-md:col-span-2" : undefined}>
              <CardHeader><CardDescription>{t}</CardDescription><CardTitle className="truncate text-xl! font-semibold tabular-nums">{v}</CardTitle></CardHeader>
            </Card>))}
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {dados.profissionais.map(p => {
            const meus = lista.agendamentos.filter(a => a.profissional_id === p.id);
            const folgas = lista.bloqueios.filter(b => !b.profissional_id || b.profissional_id === p.id);
            return <Card key={p.id}>
              <CardHeader>
                <CardTitle className="flex items-center gap-3 text-lg"><Avatar><AvatarFallback>{p.nome[0]}</AvatarFallback></Avatar>{p.nome}</CardTitle>
                <CardAction><Badge variant="secondary">{meus.filter(a => valem.includes(a)).length} no dia</Badge></CardAction>
              </CardHeader>
              <CardContent className="grid gap-2">
                {folgas.map(b => (
                  <div key={b.id} className="flex items-center gap-3 rounded-lg bg-muted p-3">
                    <CalendarOffIcon className="size-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{b.motivo || "Folga"}</p>
                      <p className="text-sm text-muted-foreground">
                        {diaDe(b.inicio) !== diaDe(b.fim) ? "Dia inteiro" : `${hora(b.inicio)} às ${hora(b.fim)}`}{!b.profissional_id && ", barbearia toda"}</p>
                    </div>
                    <Button variant="outline" onClick={() => fazer(() => api.desbloquear(b.id), "Folga removida.")}>Tirar</Button>
                  </div>))}
                {meus.map(a => <Atendimento key={a.id} a={a} dados={dados} concluir={(p, nome) => fazer(() => api.concluir(a.id, p), `Atendido por ${nome}.`)} desfaz={nivel >= 2 || a.status !== "concluido"} mudar={(s, t) => fazer(() => api.status(a.id, s), t)} />)}
                {!meus.length && !folgas.length && <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">Ninguém marcado.</p>}
              </CardContent>
            </Card>;
          })}
        </div>
      </>}
    </div>
  );
}

const ROTULO: Record<Status, string> = { confirmado: "Marcado", concluido: "Concluído", faltou: "Faltou", cancelado: "Cancelado" };

function Atendimento({ a, dados, desfaz, concluir, mudar }: {
  a: Cliente; dados: Dados; desfaz: boolean; concluir: (profissional: string, nome: string) => void; mudar: (s: Exclude<Status, "concluido">, texto: string) => void;
}) {
  const [pergunta, setPergunta] = useState(false);
  const nomeDe = (id: string | null) => dados.profissionais.find(p => p.id === id)?.nome ?? "outro profissional";
  const [certeza, setCerteza] = useState(false);
  const marcado = a.status === "confirmado";
  return (
    <article className={`flex items-start gap-3 rounded-lg border p-3 ${a.status === "cancelado" || a.status === "faltou" ? "text-muted-foreground" : ""}`}>
      <div className="w-12 shrink-0 tabular-nums"><p className="font-semibold">{hora(a.inicio)}</p><p className="text-sm text-muted-foreground">{hora(a.fim)}</p></div>
      <div className="grid min-w-0 flex-1 gap-1">
        <p className={`font-medium wrap-anywhere ${a.status === "cancelado" ? "line-through" : ""}`}>{a.nome}</p>
        <p className="text-sm text-muted-foreground">{a.servicos}</p>
        <div className="flex flex-wrap items-center gap-2 text-sm"><span className="tabular-nums">{reais(a.pago ?? a.total)}</span>
          {a.pago != null && <Badge className="bg-green-700 text-white">Pago no Pix</Badge>}
          {!marcado && <Badge variant={a.status === "faltou" ? "destructive" : "secondary"}>{ROTULO[a.status]}</Badge>}
          {marcado && a.tanto_faz && <Badge variant="outline">Cliente não escolheu</Badge>}
          {a.lembrete === "enviado" && <Badge variant="outline">Lembrete enviado</Badge>}
          {marcado && a.lembrete === "falhou" && <Badge variant="destructive" title={a.lembrete_erro ?? undefined}>Lembrete não saiu</Badge>}
          {a.atendido_por && a.atendido_por !== a.profissional_id && <span className="text-muted-foreground">Atendido por {nomeDe(a.atendido_por)}</span>}</div>
      </div>
      {marcado && <Button variant="outline" className="size-10" aria-label={`Concluir ${a.nome}`} title="Concluir" onClick={() => setPergunta(true)}><CheckIcon /></Button>}
      {(a.telefone || desfaz) && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" className="size-10" aria-label={`Opções de ${a.nome}`}><MoreHorizontalIcon /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52 *:min-h-10">
          {a.telefone && <DropdownMenuItem asChild><a target="_blank" rel="noopener"
            href={zap(`Olá, ${a.nome}! Aqui é da Barbearia Alcapone, sobre seu horário de ${diaMes(diaDe(a.inicio))} às ${hora(a.inicio)}.`, "55" + a.telefone)}><MessageCircleIcon />Chamar no WhatsApp</a></DropdownMenuItem>}
          {marcado ? <>
            <DropdownMenuItem onSelect={() => mudar("faltou", "Falta registrada.")}><UserXIcon />Cliente faltou</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setCerteza(true)}><XIcon />Cancelar horário</DropdownMenuItem>
          </> : desfaz && <>
            {a.status === "concluido" && <DropdownMenuItem onSelect={() => setPergunta(true)}><UsersIcon />Mudar quem atendeu</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => mudar("confirmado", "Voltou para marcado.")}><UndoIcon />Voltar para marcado</DropdownMenuItem></>}
        </DropdownMenuContent>
      </DropdownMenu>}
      <PerguntaQuem nome={a.nome} sugerido={a.atendido_por ?? (a.tanto_faz ? null : a.profissional_id)} dados={dados} aberto={pergunta} fechar={() => setPergunta(false)} escolher={p => concluir(p, nomeDe(p))} />
      <AlertDialog open={certeza} onOpenChange={setCerteza}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar o horário de {a.nome}?</AlertDialogTitle>
            <AlertDialogDescription>O cliente não recebe aviso automático. Avise pelo WhatsApp.{a.pago != null && ` Ele já pagou ${reais(a.pago)} pelo Pix, que precisa ser devolvido.`}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Manter</AlertDialogCancel>
            <AlertDialogAction onClick={() => mudar("cancelado", "Horário cancelado.")}>Sim, cancelar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

function Folga({ dados, dia, salvo }: { dados: Dados; dia: string; salvo: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState("");

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), txt = (n: string) => String(f.get(n) ?? "") || null;
    const quem = txt("quem");
    setErro("");
    try {
      const n = await api.bloquear(dia, txt("de"), txt("ate"), quem === "todos" ? null : quem, txt("motivo") ?? "");
      setAberto(false); salvo();
      if (n) toast.warning(`Folga salva, mas ${n === 1 ? "1 cliente já estava marcado" : `${n} clientes já estavam marcados`} nesse período. Avise e cancele, se for o caso.`, { duration: 12000 });
      else toast.success("Folga salva.");
    } catch (x) { setErro(msg(x)); }
  }

  return (
    <Dialog open={aberto} onOpenChange={a => { setAberto(a); setErro(""); }}>
      <DialogTrigger asChild><Button variant="outline" className="h-10 sm:ml-auto"><CalendarOffIcon />Folga</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Folga em {NOMES[semana(dia)].toLowerCase()}, {diaMes(dia)}</DialogTitle>
          <DialogDescription>Os horários somem do site nesse período.</DialogDescription>
        </DialogHeader>
        <form onSubmit={salvar}>
          <FieldGroup className="gap-4">
            <Field><FieldLabel htmlFor="quem">Quem</FieldLabel>
              <Select name="quem" defaultValue="todos"><SelectTrigger id="quem" className="h-10! w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="todos">Barbearia toda</SelectItem>
                  {dados.profissionais.map(p => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}</SelectContent></Select></Field>
            <div className="grid grid-cols-2 gap-4">
              <Field><FieldLabel htmlFor="de">Das</FieldLabel><Input id="de" name="de" type="time" className="h-10" /></Field>
              <Field><FieldLabel htmlFor="ate">Até</FieldLabel><Input id="ate" name="ate" type="time" className="h-10" /></Field>
            </div>
            <FieldDescription>Deixe os horários vazios para o dia inteiro.</FieldDescription>
            <Field><FieldLabel htmlFor="motivo">Motivo (opcional)</FieldLabel><Input id="motivo" name="motivo" maxLength={80} className="h-10" /></Field>
            {erro && <FieldError>{erro}</FieldError>}
            <DialogFooter><Button className="h-10">Salvar folga</Button></DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Uma linha de serviço ou produto: nome, campos e o botão de remover.
function Item({ nome, foto, aviso, remover, colunas, children }: { nome: string; foto?: ReactNode; aviso: string; remover: () => Promise<void>; colunas: string; children: ReactNode }) {
  const [certeza, setCerteza] = useState(false);
  return (
    <div className={`grid items-end gap-3 py-3 ${colunas}`}>
      <div className="flex min-w-0 items-center gap-3 self-center">{foto}<p className="min-w-0 font-medium wrap-anywhere">{nome}</p></div>
      <Button type="button" variant="ghost" className="size-10 justify-self-end text-muted-foreground max-sm:self-center sm:order-last" aria-label={`Remover ${nome}`} title="Remover" onClick={() => setCerteza(true)}><Trash2Icon /></Button>
      {children}
      <AlertDialog open={certeza} onOpenChange={setCerteza}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover {nome}?</AlertDialogTitle>
            <AlertDialogDescription>{aviso}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Manter</AlertDialogCancel>
            <AlertDialogAction className="h-10" onClick={() => remover().then(() => toast.success(`${nome} removido.`), x => toast.error(msg(x), { duration: 10000 }))}>Sim, remover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const NoSite = ({ nome, ativo, mudar }: { nome: string; ativo: boolean; mudar: (a: boolean) => void }) => (
  <label className="flex h-10 items-center gap-2"><Switch checked={ativo} onCheckedChange={mudar} aria-label={`${nome} aparece no site`} /><span className="w-12 text-sm text-muted-foreground">{ativo ? "No site" : "Oculto"}</span></label>
);

// Sem grupos, cadastra produto; com grupos, cadastra serviço.
function Novo({ titulo, grupos, criar }: { titulo: string; grupos?: string[]; criar: (f: { nome: string; preco: number; grupo: string; minutos: number; foto: string | null; estoque: number | null }) => Promise<void> }) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [foto, setFoto] = useState<string | null>(null);

  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), nome = String(f.get("nome")).trim();
    setErro(""); setEnviando(true);
    try {
      await criar({ nome, preco: Math.round(Number(f.get("preco")) * 100), grupo: String(f.get("grupo")), minutos: Number(f.get("minutos")), foto, estoque: f.get("estoque") ? Number(f.get("estoque")) : null });
      setAberto(false); toast.success(`${nome} adicionado.`);
    } catch (x) { setErro(msg(x)); }
    setEnviando(false);
  }

  return (
    <Dialog open={aberto} onOpenChange={a => { setAberto(a); setErro(""); setFoto(null); }}>
      <DialogTrigger asChild><Button variant="outline" className="h-10"><PlusIcon />Adicionar</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>Aparece no site assim que você salvar.</DialogDescription>
        </DialogHeader>
        <form onSubmit={salvar}>
          <FieldGroup className="gap-4">
            <Field><FieldLabel htmlFor="novo-nome">Nome</FieldLabel><Input id="novo-nome" name="nome" required minLength={2} maxLength={60} className="h-10" /></Field>
            {grupos && <Field><FieldLabel htmlFor="novo-grupo">Grupo</FieldLabel>
              <Select name="grupo" defaultValue={grupos[0]}><SelectTrigger id="novo-grupo" className="h-10! w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{grupos.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent></Select></Field>}
            <div className="grid grid-cols-2 gap-4">
              <Field><FieldLabel htmlFor="novo-preco">Preço (R$)</FieldLabel><Input id="novo-preco" name="preco" type="number" min={0} step="0.01" required className="h-10" /></Field>
              {grupos && <Field><FieldLabel htmlFor="novo-minutos">Minutos</FieldLabel><Input id="novo-minutos" name="minutos" type="number" min={5} max={480} step={5} defaultValue={30} required className="h-10" /></Field>}
              {!grupos && <Field><FieldLabel htmlFor="novo-estoque">Quantidade (opcional)</FieldLabel><Input id="novo-estoque" name="estoque" type="number" min={0} max={9999} step={1} className="h-10" /></Field>}
            </div>
            {!grupos && <div className="flex items-center gap-3">
              <EscolherFoto src={foto} nome="novo produto" escolher={setFoto} falhou={setErro} />
              <p className="flex-1 text-sm text-muted-foreground">{foto ? "Toque na foto para trocar." : "Foto (opcional)"}</p>
              {foto && <Button type="button" variant="ghost" className="h-10" onClick={() => setFoto(null)}>Tirar foto</Button>}
            </div>}
            {erro && <FieldError>{erro}</FieldError>}
            <DialogFooter><Button className="h-10" disabled={enviando}>{enviando && <Spinner />}Adicionar</Button></DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Ajustes({ dados, salvo }: { dados: Dados; salvo: () => void }) {
  const [servicos, setServicos] = useState<ServicoPainel[] | null>(null);
  const [produtos, setProdutos] = useState<ProdutoPainel[] | null>(null);
  const [expediente, setExpediente] = useState<Expediente[]>(dados.expediente);
  const [pix, setPix] = useState(dados.pix);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    api.servicos().then(setServicos, e => toast.error(msg(e)));
    api.produtos().then(setProdutos, e => toast.error(msg(e)));
  }, []);

  async function salvar(e: FormEvent, acao: () => Promise<void>) {
    e.preventDefault();
    setSalvando(true);
    try { await acao(); toast.success("Ajustes salvos."); salvo(); }
    catch (x) { toast.error(msg(x)); }
    setSalvando(false);
  }
  const servico = (id: string, m: Partial<ServicoPainel>) => setServicos(l => l && l.map(s => s.id === id ? { ...s, ...m } : s));
  const produto = (id: number, m: Partial<ProdutoPainel>) => setProdutos(l => l && l.map(p => p.id === id ? { ...p, ...m } : p));
  async function trocarFoto(p: ProdutoPainel, imagem: string | null) {
    try { await api.fotoProduto(p.id, imagem); produto(p.id, { imagem }); toast.success(imagem ? "Foto salva." : "Foto removida."); }
    catch (x) { toast.error(msg(x)); }
  }
  const grupos = [...new Set(["Cabelo e barba", "Rosto e cuidados", ...(servicos ?? []).filter(s => !s.partes).map(s => s.grupo)])];
  const horario = (dia: number, m: Partial<Expediente>) => setExpediente(l => l.map(x => x.dia === dia ? { ...x, ...m } : x));
  const botao = <Button size="lg" className="mt-6 max-sm:w-full" disabled={salvando}>{salvando && <Spinner />}Salvar</Button>;

  return (
    <Tabs defaultValue="servicos" className="gap-6">
      <TabsList className="h-auto! max-sm:w-full">{[["servicos", "Serviços"], ["produtos", "Produtos"], ["horario", "Funcionamento"], ...(dados.pix ? [["pix", "Pix"]] : [])].map(([v, t]) => <TabsTrigger key={v} value={v} className="min-h-10 px-3 sm:px-4">{t}</TabsTrigger>)}</TabsList>
      <TabsContent value="servicos">
        <Card>
          <CardHeader><CardTitle className="text-lg">Serviços e preços</CardTitle><CardDescription>Quem já marcou continua com o preço antigo.</CardDescription>
            <CardAction><Novo titulo="Novo serviço" grupos={grupos} criar={async f => { const s = await api.criarServico(f); setServicos(l => l && [...l, s]); salvo(); }} /></CardAction></CardHeader>
          <CardContent>
            {!servicos ? <Skeleton className="h-72 w-full" /> : <form onSubmit={e => salvar(e, async () => { for (const s of servicos) await api.salvarServico(s); })}>
              <div className="grid divide-y">
                {servicos.map(s => (
                  <Item key={s.id} nome={s.nome} colunas="grid-cols-[1fr_1fr_auto] max-sm:[&>div:first-child]:col-span-2 sm:grid-cols-[minmax(0,1fr)_120px_120px_auto_auto]"
                    aviso="O serviço sai do site. Quem já marcou continua marcado. Para tirar só por um tempo, deixe oculto."
                    remover={async () => { await api.removerServico(s.id); setServicos(l => l && l.filter(x => x.id !== s.id)); salvo(); }}>
                    <Field className="gap-1"><FieldLabel htmlFor={`p-${s.id}`} className="text-muted-foreground">Preço (R$)</FieldLabel>
                      <Input id={`p-${s.id}`} type="number" min={0} step="0.01" required className="h-10" defaultValue={s.preco / 100} onChange={e => servico(s.id, { preco: Math.round(+e.target.value * 100) })} /></Field>
                    <Field className="gap-1"><FieldLabel htmlFor={`m-${s.id}`} className="text-muted-foreground">Minutos</FieldLabel>
                      <Input id={`m-${s.id}`} type="number" min={5} max={480} step={5} required className="h-10" defaultValue={s.minutos} onChange={e => servico(s.id, { minutos: +e.target.value })} /></Field>
                    <NoSite nome={s.nome} ativo={s.ativo} mudar={ativo => servico(s.id, { ativo })} />
                  </Item>))}
              </div>
              {botao}
            </form>}
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="produtos">
        <Card>
          <CardHeader><CardTitle className="text-lg">Produtos</CardTitle><CardDescription>O cliente reserva pelo WhatsApp. Toque no quadrado para pôr ou trocar a foto.</CardDescription>
            <CardAction><Novo titulo="Novo produto" criar={async f => { const p = await api.criarProduto(f); setProdutos(l => l && [...l, p]); salvo();
              if (f.estoque !== null) await api.moverEstoque(p.id, "contagem", f.estoque).catch(x => toast.error(`A quantidade não foi salva. ${msg(x)}`));
              if (f.foto) await trocarFoto(p, f.foto); }} /></CardAction></CardHeader>
          <CardContent>
            {!produtos ? <Skeleton className="h-72 w-full" />
            : !produtos.length ? <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">Nenhum produto. Toque em Adicionar.</p>
            : <form onSubmit={e => salvar(e, async () => { for (const p of produtos) await api.salvarProduto(p); })}>
              <div className="grid divide-y">
                {produtos.map(p => (
                  <Item key={p.id} nome={p.nome}
                    foto={<div className="grid justify-items-center"><EscolherFoto src={p.imagem} nome={p.nome} escolher={i => trocarFoto(p, i)} falhou={m => toast.error(m)} />
                      {p.imagem && <Button type="button" variant="ghost" className="h-8 px-1.5 text-xs text-muted-foreground" aria-label={`Tirar a foto de ${p.nome}`} onClick={() => trocarFoto(p, null)}>Tirar</Button>}</div>}
                    colunas="grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1fr)_120px_auto_auto]"
                    aviso="O produto sai do site. Para tirar só por um tempo, deixe oculto."
                    remover={async () => { await api.removerProduto(p.id); setProdutos(l => l && l.filter(x => x.id !== p.id)); salvo(); }}>
                    <Field className="gap-1"><FieldLabel htmlFor={`pr-${p.id}`} className="text-muted-foreground">Preço (R$)</FieldLabel>
                      <Input id={`pr-${p.id}`} type="number" min={0} step="0.01" required className="h-10" defaultValue={p.preco / 100} onChange={e => produto(p.id, { preco: Math.round(+e.target.value * 100) })} /></Field>
                    <NoSite nome={p.nome} ativo={p.ativo} mudar={ativo => produto(p.id, { ativo })} />
                  </Item>))}
              </div>
              {botao}
            </form>}
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="horario">
        <Card>
          <CardHeader><CardTitle className="text-lg">Horário de funcionamento</CardTitle><CardDescription>Para um dia só, use Folga na agenda.</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={e => salvar(e, async () => { for (const x of expediente) await api.salvarExpediente(x); })}>
              <div className="grid divide-y">
                {[1, 2, 3, 4, 5, 6, 0].map(d => expediente.find(x => x.dia === d)!).map(x => (
                  <div key={x.dia} className="flex min-h-16 flex-wrap items-center gap-3 py-3">
                    <label className="flex flex-1 items-center gap-3 font-medium"><Switch checked={x.abre !== null} onCheckedChange={v => horario(x.dia, v ? { abre: "08:30", fecha: "20:00" } : { abre: null, fecha: null })} />{NOMES[x.dia]}</label>
                    {x.abre !== null ? <div className="flex items-center gap-2">
                      <Input type="time" required aria-label={`${NOMES[x.dia]}: abre`} className="h-10 w-28" value={x.abre} onChange={e => horario(x.dia, { abre: e.target.value })} />
                      às
                      <Input type="time" required aria-label={`${NOMES[x.dia]}: fecha`} className="h-10 w-28" value={x.fecha ?? ""} onChange={e => horario(x.dia, { fecha: e.target.value })} />
                    </div> : <span className="text-muted-foreground">Fechado</span>}
                  </div>))}
              </div>
              {botao}
            </form>
          </CardContent>
        </Card>
      </TabsContent>
      {pix && <TabsContent value="pix" className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-lg">Pix antecipado</CardTitle><CardDescription>Depois de marcar, o cliente pode pagar antes, se quiser. Quem não paga continua com o horário.</CardDescription></CardHeader>
          <CardContent>
            <form className="grid gap-5" onSubmit={e => salvar(e, () => api.salvarPix(pix))}>
              <label className="flex min-h-10 items-center gap-3 font-medium"><Switch checked={pix.ativo} onCheckedChange={ativo => setPix({ ...pix, ativo })} />Oferecer no site</label>
              <Field className="max-w-60"><FieldLabel htmlFor="pix-desconto">Desconto para quem paga antes (%)</FieldLabel>
                <Input id="pix-desconto" type="number" inputMode="numeric" min={0} max={50} step={1} required className="h-10" defaultValue={pix.desconto} onChange={e => setPix({ ...pix, desconto: Number(e.target.value) })} />
                <FieldDescription>{pix.desconto > 0 ? `Um serviço de R$ 40 sai por ${reais(4000 - Math.round(40 * pix.desconto))}.` : "Com 0, o cliente paga o preço normal."}</FieldDescription></Field>
              <div>{botao}</div>
            </form>
          </CardContent>
        </Card>
        <PreviaPix desconto={Math.min(Math.max(pix.desconto || 0, 0), 50)} />
      </TabsContent>}
    </Tabs>
  );
}
