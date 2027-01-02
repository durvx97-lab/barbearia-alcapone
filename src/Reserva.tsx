import { useEffect, useRef, useState, type FormEvent } from "react";
import { ptBR } from "react-day-picker/locale/pt-BR";
import {
  ArrowLeftIcon, CalendarIcon, CalendarXIcon, CheckIcon, ClockIcon, MailCheckIcon, QrCodeIcon, ScissorsIcon, StoreIcon, UserIcon, UsersIcon, type LucideIcon,
} from "lucide-react";
import { api, conta, emailValido, PIX_FICTICIO, type Agendamento, type Dados, type Servico } from "./api";
import { Codigo } from "./Codigo";
import { diaDate, dateDia, diaMes, duracao, hoje, hora, NOMES, reais, resolver, semana, somar, tocar } from "./util";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const ligado = "data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground";

function BotaoServico({ s, marcado, tocar }: { s: Servico; marcado: boolean; tocar: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={marcado} onClick={tocar}
      className="flex min-h-16 w-full items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 aria-checked:border-primary aria-checked:bg-primary/10">
      <span className={`grid size-5 shrink-0 place-items-center rounded-[5px] border ${marcado ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>
        {marcado && <CheckIcon className="size-3.5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{s.nome}</span>
        <span className="block text-sm text-muted-foreground">{duracao(s.minutos)}</span>
      </span>
      <span className="font-semibold tabular-nums">{reais(s.preco)}</span>
    </button>
  );
}

const PERIODOS: [string, (h: string) => boolean][] = [
  ["Manhã", h => h < "12:00"], ["Tarde", h => h >= "12:00" && h < "18:00"], ["Noite", h => h >= "18:00"],
];

const ETAPAS = ["Serviço", "Profissional", "Data", "Horário", "Resumo"];
const TEXTOS = [
  ["O que você quer fazer?", "Escolha um ou mais. Os combos entram sozinhos quando compensam."],
  ["Com quem?", "Escolha um profissional ou deixe a gente encaixar."],
  ["Qual dia?", "Dá para marcar com até 60 dias de antecedência."],
  ["Qual horário?", ""],
  ["Confira e confirme", ""],
];
const SERVICO = 0, PROFISSIONAL = 1, DATA = 2, HORARIO = 3, RESUMO = 4;

type Props = { dados: Dados; equipe?: boolean; pronto: (a: Agendamento, pix: boolean) => void };

export function Reserva({ dados, equipe, pronto }: Props) {
  const aberto = (d: string) => dados.expediente.some(e => e.dia === semana(d) && e.abre);
  const [etapa, setEtapa] = useState(SERVICO);
  const [escolha, setEscolha] = useState<string[]>([]);
  const [quem, setQuem] = useState<string>(); // id do profissional ou "todos"
  const [dia, setDia] = useState<string>();
  const [inicio, setInicio] = useState("");
  const [livres, setLivres] = useState<string[] | null>(null);
  const [erroLivres, setErroLivres] = useState("");
  const [versao, setVersao] = useState(0);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [logado, setLogado] = useState<string | null>(null); // e-mail já validado neste aparelho
  const [esperando, setEsperando] = useState(false);         // código enviado, falta digitar
  const [aviso, setAviso] = useState("");
  const [pagar, setPagar] = useState("barbearia"); // ou "pix": abre o QR Code assim que marcar
  const [enviando, setEnviando] = useState(false);
  const topo = useRef<HTMLDivElement>(null);

  const itens = resolver(dados.servicos, escolha);
  const total = itens.reduce((t, s) => t + s.preco, 0);
  const temPix = !equipe && (dados.pix ? dados.pix.ativo : PIX_FICTICIO) && total > 0, pix = temPix && pagar === "pix";
  const minutos = itens.reduce((t, s) => t + s.minutos, 0);
  const grupos = [...new Set(dados.servicos.map(s => s.grupo))];
  const chave = escolha.join();
  const profissional = quem === "todos" ? "Tanto faz" : dados.profissionais.find(p => p.id === quem)?.nome;
  const quando = dia ? `${dia === hoje() ? "Hoje" : NOMES[semana(dia)]}, ${diaMes(dia)}` : "";

  // O que já foi escolhido em cada etapa; só dá para pular até a primeira vazia.
  const feito = [
    itens.length > 1 ? `${itens.length} serviços` : itens[0]?.nome ?? "",
    profissional ?? "", dia ? diaMes(dia) : "", inicio ? hora(inicio) : "",
  ];
  const limite = feito.includes("") ? feito.indexOf("") : RESUMO;

  useEffect(() => {
    let vale = true;
    setLivres(null); setErroLivres("");
    if (!chave || !quem || !dia) return;
    api.livres(dia, chave.split(","), quem === "todos" ? null : quem).then(
      l => { if (vale) { setLivres(l); setInicio(i => l.includes(i) ? i : ""); } },
      e => { if (vale) setErroLivres(e.message); });
    return () => { vale = false; };
  }, [dia, quem, chave, versao]);

  useEffect(() => { if (!equipe) conta.email().then(setLogado); }, [equipe]);

  function ir(n: number) {
    setEtapa(n); setAviso(""); setEsperando(false);
    // Depois que a etapa nova aparece, leva a tela e o leitor de tela até o título.
    setTimeout(() => {
      topo.current?.scrollIntoView({ block: "start" });
      topo.current?.querySelector<HTMLElement>("[data-titulo]")?.focus({ preventScroll: true });
    });
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const digitos = telefone.replace(/\D/g, "");
    const falta = nome.trim().length < 2 ? "Escreva seu nome."
      : digitos.length < 10 && !(equipe && !digitos) ? "Escreva o telefone com DDD."
      : !equipe && !logado && !emailValido(email) ? "Escreva seu e-mail." : "";
    setAviso(falta);
    if (falta) return;
    if (!inicio) { ir(HORARIO); return; }
    setEnviando(true);
    try {
      if (!equipe && !await conta.email()) {
        if (!emailValido(email)) { setLogado(null); setAviso("Escreva seu e-mail."); return; }
        await conta.enviarCodigo(email);
        setEsperando(true);
      } else await marcar();
    } catch (x) {
      setAviso((x as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function marcar() {
    if (!equipe) setLogado(await conta.email());
    setEsperando(false); setEnviando(true);
    try {
      pronto(await api.agendar({ servicos: escolha, inicio, nome, telefone, profissional: quem === "todos" ? null : quem! }), pix);
    } catch (x) {
      const m = (x as Error).message;
      if (m.startsWith("Confirme seu e-mail")) { await conta.sair(); setLogado(null); }
      if (m.includes("não está mais livre")) { setInicio(""); setVersao(v => v + 1); ir(HORARIO); }
      setAviso(m);
    } finally {
      setEnviando(false);
    }
  }

  const linha = (Icone: LucideIcon, texto: string, n: number) => (
    <li className="flex items-center gap-3">
      <Icone className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">{texto}</span>
      <Button type="button" variant="ghost" className="h-10" onClick={() => ir(n)} aria-label={`Trocar ${ETAPAS[n].toLowerCase()}`}>Trocar</Button>
    </li>
  );

  return (
    <div ref={topo} className="mx-auto grid w-full max-w-3xl scroll-mt-20 gap-4">
      <ol className="grid grid-cols-5 gap-2" aria-label="Etapas do agendamento">
        {ETAPAS.map((t, i) => (
          <li key={t}>
            <button type="button" disabled={i > limite} onClick={() => ir(i)} aria-current={i === etapa ? "step" : undefined} aria-label={`${i + 1}. ${t}`}
              className="group grid min-h-11 w-full content-start gap-2 rounded-md pt-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default">
              <span className={`h-1.5 rounded-full ${i <= etapa ? "bg-primary" : i <= limite ? "bg-muted-foreground" : "bg-muted"}`} />
              <span className={`text-sm max-sm:hidden ${i === etapa ? "font-medium" : "text-muted-foreground"}`}>
                {t}<span className="block truncate text-foreground">{i !== etapa && feito[i]}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>

      <Card className="overflow-visible">
        <CardHeader>
          <p className="text-sm text-muted-foreground sm:hidden">Etapa {etapa + 1} de 5</p>
          <CardTitle className="text-xl"><h3 data-titulo tabIndex={-1} className="outline-none">{TEXTOS[etapa][0]}</h3></CardTitle>
          {(etapa === HORARIO || TEXTOS[etapa][1]) && <CardDescription>{etapa === HORARIO ? `${quando}, ${duracao(minutos)}` : TEXTOS[etapa][1]}</CardDescription>}
        </CardHeader>

        {etapa === SERVICO && <CardContent>
          <Tabs defaultValue={grupos[0]} className="gap-4">
            <TabsList className="h-auto! w-full flex-wrap">
              {grupos.map(g => <TabsTrigger key={g} value={g} className="min-h-10 px-2 max-sm:text-[13px]">{g}</TabsTrigger>)}
            </TabsList>
            {grupos.map(g => (
              <TabsContent key={g} value={g} className="grid content-start gap-2 text-base sm:grid-cols-2">
                {dados.servicos.filter(s => s.grupo === g).map(s => (
                  <BotaoServico key={s.id} s={s}
                    marcado={s.partes ? itens.includes(s) : escolha.includes(s.id)}
                    tocar={() => setEscolha(e => tocar(dados.servicos, e, s))} />
                ))}
              </TabsContent>
            ))}
          </Tabs>
        </CardContent>}

        {etapa === PROFISSIONAL && <CardContent>
          <ToggleGroup type="single" variant="outline" value={quem ?? ""} aria-label="Profissional"
            onValueChange={v => { if (v) setQuem(v); ir(DATA); }} className="grid w-full gap-2 sm:grid-cols-3">
            {[{ id: "todos", nome: "Tanto faz" }, ...dados.profissionais].map(p => (
              <ToggleGroupItem key={p.id} value={p.id} className={`h-18 justify-start gap-3 px-4 text-base ${ligado}`}>
                <Avatar><AvatarFallback className="text-foreground">{p.id === "todos" ? <UsersIcon /> : p.nome[0]}</AvatarFallback></Avatar>
                {p.nome}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </CardContent>}

        {etapa === DATA && <CardContent>
          <Calendar mode="single" required locale={ptBR} selected={dia ? diaDate(dia) : undefined} defaultMonth={diaDate(dia ?? hoje())}
            onSelect={d => { setDia(dateDia(d)); ir(HORARIO); }} today={diaDate(hoje())} showOutsideDays={false}
            startMonth={diaDate(hoje())} endMonth={diaDate(somar(hoje(), 60))}
            disabled={d => dateDia(d) < hoje() || dateDia(d) > somar(hoje(), 60) || !aberto(dateDia(d))}
            className="mx-auto p-0 text-base [--cell-size:--spacing(10)] sm:[--cell-size:--spacing(13)]" />
        </CardContent>}

        {etapa === HORARIO && <CardContent className="grid gap-5" aria-live="polite">
          {aviso && <FieldError>{aviso}</FieldError>}
          {erroLivres ? <><FieldError>{erroLivres}</FieldError><Button type="button" variant="outline" size="lg" onClick={() => setVersao(v => v + 1)}>Tentar de novo</Button></>
            : !livres ? <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
            : !livres.length ? (
              <Empty className="border p-6">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><CalendarXIcon /></EmptyMedia>
                  <EmptyTitle>Sem horário livre</EmptyTitle>
                  <EmptyDescription>Tente outro dia{quem !== "todos" && " ou outro profissional"}.</EmptyDescription>
                </EmptyHeader>
                <Button type="button" size="lg" onClick={() => ir(DATA)}>Escolher outro dia</Button>
              </Empty>)
            : PERIODOS.map(([titulo, cabe]) => {
                const l = livres.filter(h => cabe(hora(h)));
                return !!l.length && (
                  <div key={titulo} className="grid gap-2">
                    <p className="text-sm text-muted-foreground">{titulo}</p>
                    <ToggleGroup type="single" variant="outline" size="lg" aria-label={titulo}
                      value={l.includes(inicio) ? inicio : ""} onValueChange={v => { if (v) setInicio(v); ir(RESUMO); }}
                      className="grid w-full grid-cols-4 sm:grid-cols-6">
                      {l.map(h => <ToggleGroupItem key={h} value={h} className={`px-0 tabular-nums ${ligado}`}>{hora(h)}</ToggleGroupItem>)}
                    </ToggleGroup>
                  </div>);
              })}
        </CardContent>}

        {etapa === RESUMO && <form id="reserva" onSubmit={enviar} noValidate>
          <CardContent className="grid gap-6 text-base sm:grid-cols-2">
            <div className="grid content-start gap-3">
              <ul className="grid gap-1">
                {linha(ScissorsIcon, itens.map(s => s.nome).join(", "), SERVICO)}
                {linha(UserIcon, profissional ?? "", PROFISSIONAL)}
                {linha(CalendarIcon, quando, DATA)}
                {linha(ClockIcon, inicio ? `${hora(inicio)}, ${duracao(minutos)}` : "Escolha a hora", HORARIO)}
              </ul>
              <Separator />
              <div className="flex items-baseline justify-between font-semibold">
                <span>Total</span><span className="text-2xl tabular-nums">{reais(total)}</span>
              </div>
              {temPix && <div className="grid gap-2 pt-3">
                <p id="como-pagar" className="font-medium">Como quer pagar?</p>
                <ToggleGroup type="single" variant="outline" value={pagar} aria-labelledby="como-pagar" onValueChange={v => { if (v) setPagar(v); }} className="grid w-full grid-cols-2">
                  <ToggleGroupItem value="barbearia" className={`h-12 ${ligado}`}><StoreIcon />Na barbearia</ToggleGroupItem>
                  <ToggleGroupItem value="pix" className={`h-12 ${ligado}`}><QrCodeIcon />Pix agora</ToggleGroupItem>
                </ToggleGroup>
                <p className="text-sm text-muted-foreground" aria-live="polite">{pix ? "O QR Code aparece assim que o horário for marcado." : "Você paga no dia, depois do atendimento."}</p>
              </div>}
            </div>
            {esperando ? <Codigo email={email} pronto={marcar} trocar={() => setEsperando(false)} /> : <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="nome">{equipe ? "Nome do cliente" : "Seu nome"}</FieldLabel>
                <Input id="nome" className="h-11" autoComplete={equipe ? "off" : "name"} maxLength={60} value={nome} onChange={e => setNome(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="telefone">{equipe ? "Telefone (opcional)" : "Seu WhatsApp com DDD"}</FieldLabel>
                <Input id="telefone" className="h-11" type="tel" autoComplete={equipe ? "off" : "tel-national"} maxLength={20} value={telefone} onChange={e => setTelefone(e.target.value)} />
                {!equipe && <FieldDescription>Ao marcar, você aceita receber um lembrete do horário no WhatsApp, 1 hora antes.</FieldDescription>}
                {!equipe && <FieldDescription>Usamos só para falar sobre este horário.</FieldDescription>}
              </Field>
              {!equipe && (logado
                ? <div className="flex items-center gap-3">
                    <MailCheckIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 break-all">{logado}</span>
                    <Button type="button" variant="ghost" className="h-10" aria-label="Trocar e-mail"
                      onClick={async () => { await conta.sair(); setLogado(null); }}>Trocar</Button>
                  </div>
                : <Field>
                    <FieldLabel htmlFor="email">Seu e-mail</FieldLabel>
                    <Input id="email" className="h-11" type="email" autoComplete="email" maxLength={120} value={email} onChange={e => setEmail(e.target.value)} />
                    <FieldDescription>Enviamos um código para confirmar que é você.</FieldDescription>
                  </Field>)}
              {aviso && <FieldError>{aviso}</FieldError>}
            </FieldGroup>}
          </CardContent>
        </form>}

        <CardFooter className={`gap-3 bg-card ${etapa === SERVICO ? "sticky bottom-0 z-10" : ""}`}>
          {etapa > SERVICO && <Button type="button" variant="outline" size="lg" onClick={() => ir(etapa - 1)}><ArrowLeftIcon />Voltar</Button>}
          {etapa === SERVICO && <>
            <p className="min-w-0 flex-1 text-base" aria-live="polite">{itens.length
              ? <><span className="block font-semibold tabular-nums">{reais(total)}</span><span className="block text-sm text-muted-foreground">{duracao(minutos)}</span></>
              : <span className="text-sm text-muted-foreground">Nenhum serviço escolhido</span>}</p>
            <Button type="button" size="lg" disabled={!itens.length} onClick={() => ir(PROFISSIONAL)}>Continuar</Button>
          </>}
          {etapa === RESUMO && !esperando && <Button form="reserva" size="lg" className="flex-1" disabled={enviando}>
            {enviando && <Spinner />}{equipe || logado ? enviando ? "Marcando…" : pix ? "Marcar e pagar com Pix" : "Marcar horário" : enviando ? "Enviando código…" : "Receber código"}
          </Button>}
        </CardFooter>
      </Card>
    </div>
  );
}
