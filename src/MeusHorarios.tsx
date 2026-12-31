import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowLeftIcon, CalendarPlusIcon, ChevronRightIcon } from "lucide-react";
import { api, conta, emailValido, type Agendamento } from "./api";
import { Codigo } from "./Codigo";
import { diaDe, diaMes, hora, NOMES, reais, rota, semana } from "./util";
import { Logo } from "@/components/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";

const STATUS = { confirmado: "Marcado", concluido: "Concluído", faltou: "Não realizado", cancelado: "Cancelado" };

function Linha({ a, passado }: { a: Agendamento; passado?: boolean }) {
  const dia = diaDe(a.inicio);
  return (
    <a href={rota(`horario/${a.codigo}`)} className="flex min-h-16 items-center gap-3 rounded-lg border px-4 py-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50">
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{NOMES[semana(dia)]}, {diaMes(dia)}, às {hora(a.inicio)}</span>
        <span className="block text-sm text-muted-foreground">{a.itens.map(i => i.nome).join(", ")} com {a.profissional}, {reais(a.total)}</span>
      </span>
      {passado && a.status !== "confirmado" && <Badge variant="secondary">{STATUS[a.status]}</Badge>}
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </a>
  );
}

export function MeusHorarios() {
  const [logado, setLogado] = useState<string | null>(); // undefined = conferindo
  const [lista, setLista] = useState<Agendamento[]>();
  const [email, setEmail] = useState("");
  const [esperando, setEsperando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  const abrir = useCallback(async () => {
    const e = await conta.email();
    setLogado(e); setErro("");
    if (e) try { setLista(await api.meus()); } catch (x) { setErro((x as Error).message); }
  }, []);
  useEffect(() => { abrir(); }, [abrir]);

  async function pedir(e: FormEvent) {
    e.preventDefault();
    if (!emailValido(email)) { setErro("Escreva seu e-mail."); return; }
    setEnviando(true); setErro("");
    try { await conta.enviarCodigo(email); setEsperando(true); }
    catch (x) { setErro((x as Error).message); }
    finally { setEnviando(false); }
  }
  async function sair() {
    await conta.sair();
    setLogado(null); setLista(undefined); setEsperando(false); setEmail(""); setErro("");
  }

  const vale = (a: Agendamento) => a.status === "confirmado" && new Date(a.inicio) > new Date();
  const proximos = lista?.filter(vale).reverse() ?? [];
  const antigos = lista?.filter(a => !vale(a)) ?? [];

  return (
    <main className="mx-auto grid min-h-svh w-full max-w-md content-center gap-6 px-4 py-10">
      <a href={rota("")} className="mx-auto"><Logo className="size-28" /></a>
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl"><h1>Meus horários</h1></CardTitle>
          <CardDescription className="break-words">{logado ? `Toque em um horário para ver ou cancelar. Você entrou como ${logado}.`
            : logado === null && !esperando ? "Use o e-mail com que você marcou. Enviamos um código para confirmar que é você." : ""}</CardDescription>
        </CardHeader>
        <CardContent className="text-base">
          {logado === undefined ? <Skeleton className="h-32 w-full" />
          : logado ? <div className="grid gap-6">
              {erro ? <><FieldError>{erro}</FieldError><Button variant="outline" size="lg" onClick={abrir}>Tentar de novo</Button></>
              : !lista ? <Skeleton className="h-32 w-full" />
              : <>
                  <div className="grid gap-2">
                    {proximos.length ? proximos.map(a => <Linha key={a.codigo} a={a} />)
                      : <p className="text-muted-foreground">Você não tem horário marcado.</p>}
                  </div>
                  <Button size="lg" variant={proximos.length ? "outline" : "default"} asChild><a href={rota("#agendar")}><CalendarPlusIcon />Marcar horário</a></Button>
                  {antigos.length > 0 && <div className="grid gap-2">
                    <h2 className="text-sm text-muted-foreground">Anteriores e cancelados</h2>
                    {antigos.map(a => <Linha key={a.codigo} a={a} passado />)}
                  </div>}
                </>}
            </div>
          : esperando ? <Codigo email={email} pronto={abrir} trocar={() => setEsperando(false)} />
          : <form onSubmit={pedir} noValidate>
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel htmlFor="email">Seu e-mail</FieldLabel>
                  <Input id="email" type="email" autoComplete="email" className="h-11" value={email} onChange={e => setEmail(e.target.value)} />
                </Field>
                {erro && <FieldError>{erro}</FieldError>}
                <Button size="lg" disabled={enviando}>{enviando && <Spinner />}Receber código</Button>
              </FieldGroup>
            </form>}
        </CardContent>
      </Card>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="ghost" className="h-11" asChild><a href={rota("")}><ArrowLeftIcon />Voltar ao site</a></Button>
        {logado && <Button variant="ghost" className="h-11" onClick={sair}>Sair</Button>}
      </div>
    </main>
  );
}
