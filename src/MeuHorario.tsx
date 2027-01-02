import { useEffect, useState } from "react";
import { ArrowLeftIcon, CalendarXIcon, ClockIcon, MapPinIcon, MessageCircleIcon, ScissorsIcon } from "lucide-react";
import { api, type Agendamento } from "./api";
import { Pix } from "./Pix";
import { diaDe, diaMes, hora, NOMES, reais, rota, semana, zap } from "./util";
import { Logo } from "@/components/logo";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { FieldError } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

const TITULO = {
  confirmado: "Horário marcado",
  concluido: "Atendimento concluído",
  faltou: "Horário não realizado",
  cancelado: "Horário cancelado",
};

export function MeuHorario({ codigo }: { codigo: string }) {
  const [a, setA] = useState<Agendamento | null>();
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(codigo)) { setA(null); return; }
    api.ver(codigo).then(setA, e => setErro(e.message));
  }, [codigo]);

  async function cancelar() {
    setEnviando(true); setErro("");
    try { setA(await api.cancelar(codigo)); }
    catch (e) { setErro((e as Error).message); }
    finally { setEnviando(false); }
  }

  const dia = a && diaDe(a.inicio);
  const quando = a && dia ? `${NOMES[semana(dia)]}, ${diaMes(dia)}, às ${hora(a.inicio)}` : "";
  const vale = a?.status === "confirmado" && new Date(a.inicio) > new Date();

  return (
    <main className="mx-auto grid min-h-svh w-full max-w-md grid-cols-1 content-center gap-6 px-4 py-10">
      <a href={rota("")} className="mx-auto"><Logo className="size-28" /></a>
      {a === undefined ? erro ? <FieldError className="text-center">{erro}</FieldError> : <Skeleton className="h-80 w-full" />
      : a === null ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon"><CalendarXIcon /></EmptyMedia>
            <EmptyTitle>Horário não encontrado</EmptyTitle>
            <EmptyDescription>Confira se o link está completo.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl"><h1>{TITULO[a.status]}</h1></CardTitle>
            {vale && <CardDescription>Para ver ou cancelar depois, entre em Meus horários com o seu e-mail.</CardDescription>}
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 text-base">
            <ul className="grid gap-3 [&_svg]:mt-1 [&_svg]:size-4 [&_svg]:shrink-0 *:flex *:gap-3">
              <li className={`font-semibold ${a.status === "cancelado" ? "line-through" : ""}`}><ClockIcon />{quando}</li>
              <li><ScissorsIcon />Com {a.profissional}</li>
              <li><MapPinIcon />Av. Jacinto Ferreira de Sá, 1837, Vila Sândano</li>
            </ul>
            <Separator />
            <div className="grid gap-2">
              {a.itens.map(i => <div key={i.nome} className="flex justify-between gap-3"><span>{i.nome}</span><span>{reais(i.preco)}</span></div>)}
              <div className="flex justify-between gap-3 text-lg font-semibold"><span>Total</span><span>{reais(a.total)}</span></div>
            </div>
            <Pix a={a} mudou={setA} />
            {erro && <FieldError>{erro}</FieldError>}
          </CardContent>
          {vale && <CardFooter className="grid gap-2">
            <Button size="lg" asChild><a target="_blank" rel="noopener" href={zap(`Olá! Sou ${a.nome}, tenho horário ${quando}.`)}><MessageCircleIcon />Falar com a barbearia</a></Button>
            <AlertDialog>
              <AlertDialogTrigger asChild><Button size="lg" variant="outline" disabled={enviando}>Cancelar horário</Button></AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Cancelar este horário?</AlertDialogTitle>
                  <AlertDialogDescription>{quando}. O horário fica livre para outro cliente.{a.pix?.estado === "pago" && ` A barbearia devolve os ${reais(a.pix.valor)} que você pagou.`}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel className="h-11">Manter horário</AlertDialogCancel>
                  <AlertDialogAction className="h-11" onClick={cancelar}>Sim, cancelar</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </CardFooter>}
        </Card>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="ghost" className="h-11" asChild><a href={rota("")}><ArrowLeftIcon />Voltar ao site</a></Button>
        <Button variant="ghost" className="h-11" asChild><a href={rota("meus-horarios")}>Meus horários</a></Button>
      </div>
    </main>
  );
}
