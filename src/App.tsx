import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { ArrowDown, Cpu, Gamepad2, Keyboard, LogIn, LogOut } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { PixelRoulette } from './components/PixelRoulette';
import { TicketBoard } from './components/TicketBoard';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import {
  ADMIN_EMAIL,
  DEFAULT_RAFFLE_STATE,
  formatCop,
  formatTicketId,
  RAFFLE_GOAL_COP,
  TICKET_PRICE_COP,
  TOTAL_TICKETS,
  type RaffleState,
  type RaffleTicket,
  type Reservation,
} from './types';

const HERO_IMG = '/src/assets/images/pixel_hero_arch_laptop_1797447423241.jpg';
const PRIZE_FIRST_IMG = '/src/assets/images/pixel_prize_redragon_k552_1797519988130.jpg';
const PRIZE_SECOND_IMG = '/src/assets/images/pixel_prize_ps3_gtav_1797519989175.jpg';
const TROPHY_IMG = '/src/assets/images/pixel_roulette_trophy_1797446523594.jpg';

function buildEmptyBoard(): RaffleTicket[] {
  return Array.from({ length: TOTAL_TICKETS }, (_, idx) => {
    const number = idx + 1;
    return {
      id: formatTicketId(number),
      number,
      status: 'available',
      holder: '',
      reservationId: '',
    };
  });
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [raffleState, setRaffleState] = useState<RaffleState>(DEFAULT_RAFFLE_STATE);
  const [ticketsMap, setTicketsMap] = useState<Record<number, RaffleTicket>>({});
  const [reservations, setReservations] = useState<Reservation[]>([]);

  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [prize1ImgFailed, setPrize1ImgFailed] = useState(false);
  const [prize2ImgFailed, setPrize2ImgFailed] = useState(false);

  const isAdmin = Boolean(
    user && user.email === ADMIN_EMAIL && user.emailVerified
  );

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Public raffle config & live roulette listener
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'raffle', 'main'),
      (snap) => {
        if (snap.exists()) {
          setRaffleState(snap.data() as RaffleState);
        } else {
          setRaffleState(DEFAULT_RAFFLE_STATE);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'raffle/main');
      }
    );
    return unsub;
  }, []);

  // Public 120-ticket non-PII board listener
  useEffect(() => {
    const q = query(
      collection(db, 'tickets'),
      where('number', '>=', 1),
      where('number', '<=', TOTAL_TICKETS),
      orderBy('number', 'asc'),
      limit(TOTAL_TICKETS)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next: Record<number, RaffleTicket> = {};
        snap.forEach((d) => {
          const data = d.data() as Omit<RaffleTicket, 'id'>;
          next[data.number] = {
            id: d.id,
            ...data,
          };
        });
        setTicketsMap(next);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'tickets');
      }
    );
    return unsub;
  }, []);

  // Private reservations listener (gated on authReady && user)
  useEffect(() => {
    if (!authReady || !user) {
      setReservations([]);
      return;
    }

    const q = isAdmin
      ? query(
          collection(db, 'reservations'),
          orderBy('createdAt', 'desc'),
          limit(100)
        )
      : query(
          collection(db, 'reservations'),
          where('buyerUid', '==', user.uid),
          limit(50)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: Reservation[] = [];
        snap.forEach((d) => {
          items.push({ ...(d.data() as Reservation), id: d.id });
        });
        items.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setReservations(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'reservations');
      }
    );
    return unsub;
  }, [authReady, user, isAdmin]);

  const tickets = useMemo(() => {
    const base = buildEmptyBoard();
    return base.map((item) => ticketsMap[item.number] || item);
  }, [ticketsMap]);

  const paidCount = useMemo(
    () => tickets.filter((t) => t.status === 'paid').length,
    [tickets]
  );
  const reservedCount = useMemo(
    () => tickets.filter((t) => t.status === 'reserved').length,
    [tickets]
  );
  const takenCount = paidCount + reservedCount;
  const raisedCop = paidCount * TICKET_PRICE_COP;
  const remainingCop = Math.max(0, RAFFLE_GOAL_COP - raisedCop);
  const progressPct = Math.min(100, Math.round((paidCount / TOTAL_TICKETS) * 100));
  const reservedPct = Math.min(
    100 - progressPct,
    Math.round((reservedCount / TOTAL_TICKETS) * 100)
  );

  const myReservations = useMemo(() => {
    if (!user) return [];
    return reservations.filter((r) => r.buyerUid === user.uid);
  }, [reservations, user]);

  return (
    <div className="min-h-screen bg-[#0f1424] text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#0f1424]/95 backdrop-blur-sm border-b-2 border-[#232e4d]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#inicio"
            className="font-pixel text-base sm:text-lg text-amber-400 whitespace-nowrap shrink-0"
          >
            Pixel Rifa PC
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            <a
              href="#premios"
              className="hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Premios
            </a>
            <a
              href="#como-funciona"
              className="hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Cómo funciona
            </a>
            <a
              href="#numeros"
              className="hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Números
            </a>
            <a
              href="#ruleta"
              className="hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Ruleta en vivo
            </a>
          </nav>

          <a
            href="#numeros"
            className="pixel-btn bg-amber-500 hover:bg-amber-400 text-[#0f1424] text-xs font-bold px-4 py-2 whitespace-nowrap shrink-0"
          >
            Elegir boletas
          </a>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split */}
        <section id="inicio" className="pixel-grid-bg py-12 sm:py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center gap-5">
                <p className="text-xs font-data text-amber-400">
                  Rifa solidaria · Estudiante de Arquitectura (9.º semestre)
                </p>

                <h1 className="font-pixel text-3xl sm:text-4xl lg:text-[40px] leading-[1.18] text-slate-50 text-balance">
                  Apoya mi regreso a clases tras el robo de mi portátil
                </h1>

                <div className="space-y-3 text-[15px] text-slate-300 leading-relaxed max-w-xl">
                  <p>
                    Soy estudiante de <strong className="text-white">Arquitectura de 9.º semestre</strong>. El pasado{' '}
                    <strong className="text-white">lunes 14 de diciembre fui atracado</strong> y me robaron tanto mi celular como el computador portátil con el que estudiaba y desarrollaba mis entregas.
                  </p>
                  <p>
                    Por las exigencias de la carrera (planimetría CAD, modelado BIM y renderizado 3D), necesito recuperar un{' '}
                    <strong className="text-white">PC portátil con especificaciones especiales</strong>. Cada boleta cuesta{' '}
                    <span className="font-data text-amber-400 font-semibold">$20.000 COP</span> (120 números del{' '}
                    <span className="font-data text-white font-semibold">001</span> al{' '}
                    <span className="font-data text-white font-semibold">120</span>) y el sorteo se hará por{' '}
                    <strong className="text-white">ruleta virtual en vivo</strong> con los participantes conectados al venderse todas.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <a
                    href="#numeros"
                    className="pixel-btn inline-flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-[#0f1424] font-bold text-sm px-6 py-3 whitespace-nowrap"
                  >
                    Elegir mis números
                    <ArrowDown className="w-4 h-4" />
                  </a>
                  <a
                    href="#ruleta"
                    className="text-sm font-semibold text-sky-400 hover:text-sky-300 hover:underline underline-offset-4 whitespace-nowrap px-2 py-2"
                  >
                    Ver ruleta en vivo
                  </a>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="pixel-panel-elevated h-full overflow-hidden bg-[#101628] min-h-[260px]">
                  {!heroImgFailed ? (
                    <img
                      src={HERO_IMG}
                      alt="Ilustración pixel art de un computador portátil con planos de arquitectura en pantalla"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover aspect-video lg:aspect-auto pixelated-img"
                    />
                  ) : (
                    <div className="w-full h-full min-h-[260px] flex flex-col items-center justify-center p-8 text-center bg-[#141c33] gap-3">
                      <Cpu className="w-12 h-12 text-amber-400" />
                      <p className="font-pixel text-sm text-slate-200">
                        Meta: Portátil para Arquitectura
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Full-width 4-Column KPI Strip */}
            <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="pixel-panel p-4">
                <p className="text-xs text-slate-400 mb-1">Boletas confirmadas</p>
                <p className="font-data text-2xl font-bold text-slate-100">
                  {paidCount} / {TOTAL_TICKETS}
                </p>
                <p className="text-xs font-data text-slate-400 mt-1">
                  {reservedCount} reservadas · {TOTAL_TICKETS - takenCount} libres
                </p>
              </div>

              <div className="pixel-panel p-4">
                <p className="text-xs text-slate-400 mb-1">Valor por boleta</p>
                <p className="font-data text-2xl font-bold text-amber-400">
                  {formatCop(TICKET_PRICE_COP)}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Números del 001 al 120
                </p>
              </div>

              <div className="pixel-panel p-4">
                <p className="text-xs text-slate-400 mb-1">Recaudado meta portátil</p>
                <p className="font-data text-2xl font-bold text-emerald-400">
                  {formatCop(raisedCop)}
                </p>
                <p className="text-xs font-data text-slate-400 mt-1">
                  Faltan {formatCop(remainingCop)}
                </p>
              </div>

              <div className="pixel-panel p-4">
                <p className="text-xs text-slate-400 mb-1">Modalidad del sorteo</p>
                <p className="font-pixel text-base sm:text-lg text-sky-400 mt-1">
                  Ruleta en vivo
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Al completarse los 120 números
                </p>
              </div>
            </div>

            {/* Full-width Modulor Progress Bar */}
            <div className="mt-4 pixel-panel p-4 sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-2 mb-2">
                <div>
                  <p className="text-[11px] font-data text-amber-400 uppercase tracking-wider">
                    Avance hasta la meta · Escala Modulor
                  </p>
                  <p className="font-data text-sm sm:text-base text-slate-200 mt-0.5">
                    <span className="text-emerald-400 font-bold">{formatCop(raisedCop)}</span>{' '}
                    <span className="text-slate-400">de {formatCop(RAFFLE_GOAL_COP)}</span>
                  </p>
                </div>
                <div className="text-right">
                  <span className="font-pixel text-lg sm:text-xl text-amber-400">
                    {progressPct}%
                  </span>
                  <p className="text-[11px] font-data text-slate-400">
                    {paidCount} pagadas{reservedCount > 0 ? ` · ${reservedCount} reservadas` : ''}
                  </p>
                </div>
              </div>

              {/* Architectural Track with standing Pixel-Art Modulor */}
              <div className="relative pt-[84px] sm:pt-[96px] pb-6 px-2 sm:px-3">
                {/* Track & Bars */}
                <div className="relative h-5 w-full bg-[#0b0f1c] border-2 border-[#324066] shadow-[inset_0_2px_0_rgba(0,0,0,0.45)]">
                  {/* Golden Ratio / Modulor vertical reference grid aligned to track width */}
                  {[
                    { pct: 23.6, label: '23.6%', color: 'border-orange-500/45', text: 'text-orange-400/90' },
                    { pct: 38.2, label: '38.2%', color: 'border-sky-400/45', text: 'text-sky-400/90' },
                    { pct: 61.8, label: '61.8%', color: 'border-orange-500/45', text: 'text-orange-400/90' },
                    { pct: 100, label: 'Meta', color: 'border-emerald-400/50', text: 'text-emerald-400/90' },
                  ].map((mark) => (
                    <div
                      key={mark.pct}
                      aria-hidden="true"
                      className={`pointer-events-none absolute -top-[72px] sm:-top-[84px] -bottom-1 border-r border-dashed ${mark.color}`}
                      style={{ left: `${mark.pct}%` }}
                    >
                      <span
                        className={`absolute top-full mt-2 text-[10px] font-data whitespace-nowrap ${
                          mark.pct === 100 ? 'right-0' : '-translate-x-1/2'
                        } ${mark.text}`}
                      >
                        {mark.label}
                      </span>
                    </div>
                  ))}

                  {/* Zero mark aligned to track start */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 top-full mt-2 text-[10px] font-data text-slate-500"
                  >
                    0%
                  </span>

                  {/* Subtle Le Corbusier Serie Roja / Azul pixel baseline segments */}
                  <div className="flex h-full w-full relative overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-500 relative"
                      style={{ width: `${progressPct}%` }}
                    >
                      <div className="absolute inset-x-0 top-0 h-1.5 bg-emerald-300/35" />
                    </div>
                    {reservedPct > 0 && (
                      <div
                        className="h-full bg-amber-500/40 border-l border-amber-400/60 transition-all duration-500"
                        style={{ width: `${reservedPct}%` }}
                        title={`${reservedCount} boletas reservadas pendientes por confirmar`}
                      />
                    )}
                  </div>

                  {/* Standing Pixel-Art Modulor Marker */}
                  <div
                    className="absolute bottom-full -mb-[2px] -translate-x-1/2 transition-all duration-500 z-10 flex flex-col items-center pointer-events-none"
                    style={{
                      left: `clamp(16px, ${progressPct}%, calc(100% - 16px))`,
                    }}
                  >
                    <span className="font-data text-[10px] font-bold bg-[#070a12] border border-amber-400 text-amber-300 px-1.5 py-0.5 leading-none mb-1 whitespace-nowrap shadow-[2px_2px_0_#070a12]">
                      {progressPct >= 100 ? '¡Meta!' : `${progressPct}%`}
                    </span>
                    <img
                      src="/assets/modulor_pixel.png"
                      alt="Figura en pixel art del Modulor de Le Corbusier marcando el avance de la meta"
                      className="h-[60px] sm:h-[74px] w-auto pixelated-img drop-shadow-[2px_2px_0_#070a12]"
                    />
                  </div>

                  {/* Plumb line inside the track marking exact fill edge */}
                  {progressPct > 0 && progressPct < 100 && (
                    <div
                      aria-hidden="true"
                      className="absolute top-0 bottom-0 w-0.5 bg-amber-300 shadow-[0_0_6px_rgba(251,191,36,0.75)] transition-all duration-500"
                      style={{ left: `${progressPct}%` }}
                    />
                  )}
                </div>
              </div>

              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-data text-slate-400">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 bg-emerald-500 border border-emerald-300/60 inline-block" />
                    Confirmadas
                  </span>
                  {reservedCount > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 bg-amber-500/45 border border-amber-400/70 inline-block" />
                      Reservadas
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-orange-400 inline-block" />
                    <span className="w-2.5 h-0.5 bg-sky-400 inline-block" />
                    Proporciones φ (Modulor)
                  </span>
                </div>
                <span>Faltan {TOTAL_TICKETS - paidCount} boletas para la meta</span>
              </div>
            </div>
          </div>
        </section>

        {/* Prizes Section */}
        <section id="premios" className="py-16 border-t border-[#232e4d]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="mb-8">
              <p className="text-xs font-data text-amber-400 mb-2">
                Dos ganadores · Dos premios
              </p>
              <h2 className="font-pixel text-2xl sm:text-3xl text-slate-100 text-balance">
                Premios de la rifa
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
              {/* 1st Prize */}
              <article className="pixel-panel-elevated flex flex-col overflow-hidden">
                <div className="aspect-[4/3] w-full bg-[#0b0f1c] border-b-2 border-[#324066] overflow-hidden">
                  {!prize1ImgFailed ? (
                    <img
                      src={PRIZE_FIRST_IMG}
                      alt="Ilustración pixel art del primer premio: $250.000 COP y teclado mecánico Redragon K552 negro"
                      referrerPolicy="no-referrer"
                      onError={() => setPrize1ImgFailed(true)}
                      className="w-full h-full object-cover pixelated-img"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 gap-2 bg-[#141c33]">
                      <Keyboard className="w-10 h-10 text-amber-400" />
                      <span className="font-pixel text-sm text-amber-400">
                        $250.000 COP + Redragon K552
                      </span>
                    </div>
                  )}
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-data text-amber-400 mb-1">
                      1er Ganador · Premio Mayor
                    </p>
                    <h3 className="font-pixel text-xl text-slate-50 mb-2">
                      $250.000 COP + Teclado Mecánico Redragon K552
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      El primer número seleccionado en la ruleta en vivo se lleva{' '}
                      <strong className="text-white">$250.000 COP</strong> (en efectivo o transferencia inmediata) junto con un{' '}
                      <strong className="text-white">Teclado Mecánico Redragon K552 LED 87 Teclas Negro</strong>{' '}
                      (1 año de uso, en excelente estado).
                    </p>
                  </div>
                </div>
              </article>

              {/* 2nd Prize */}
              <article className="pixel-panel-elevated flex flex-col overflow-hidden">
                <div className="aspect-[4/3] w-full bg-[#0b0f1c] border-b-2 border-[#324066] overflow-hidden">
                  {!prize2ImgFailed ? (
                    <img
                      src={PRIZE_SECOND_IMG}
                      alt="Ilustración pixel art del segundo premio: consola PS3 chipeada con control y GTA V"
                      referrerPolicy="no-referrer"
                      onError={() => setPrize2ImgFailed(true)}
                      className="w-full h-full object-cover pixelated-img"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 gap-2 bg-[#141c33]">
                      <Gamepad2 className="w-10 h-10 text-sky-400" />
                      <span className="font-pixel text-sm text-sky-400">
                        PS3 Chipeada + 1 Control
                      </span>
                    </div>
                  )}
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-data text-sky-400 mb-1">
                      2do Ganador · Consola Clásica
                    </p>
                    <h3 className="font-pixel text-xl text-slate-50 mb-2">
                      PS3 Chipeada + 1 Control
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      El segundo número ganador de la ruleta en vivo se lleva una{' '}
                      <strong className="text-white">PlayStation 3 chipeada</strong>{' '}
                      con <strong className="text-white">1 control inalámbrico</strong>{' '}
                      (usada, en excelente estado) lista para jugar títulos como{' '}
                      <strong className="text-white">GTA V</strong> y más clásicos.
                    </p>
                  </div>
                </div>
              </article>
            </div>

            {/* How it works 3-step editorial strip */}
            <div
              id="como-funciona"
              className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4"
            >
              <div className="pixel-panel p-5">
                <p className="font-data text-xs text-amber-400 mb-1">01. Elige tus números</p>
                <h3 className="font-semibold text-base text-slate-100 mb-1">
                  Tablero del 001 al 120
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Selecciona uno o varios números disponibles en el tablero interactivo o usa el botón de número al azar.
                </p>
              </div>
              <div className="pixel-panel p-5">
                <p className="font-data text-xs text-amber-400 mb-1">02. Confirma tu boleta</p>
                <h3 className="font-semibold text-base text-slate-100 mb-1">
                  $20.000 COP por número
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Aparta en línea o por WhatsApp, realiza la transferencia y tu nombre quedará marcado como Pagado en el tablero.
                </p>
              </div>
              <div className="pixel-panel p-5">
                <p className="font-data text-xs text-sky-400 mb-1">03. Sorteo en vivo</p>
                <h3 className="font-semibold text-base text-slate-100 mb-1">
                  Ruleta virtual conectada
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Al completarse la venta de los 120 números haremos la rifa virtual por ruleta en vivo con todos conectados aquí mismo.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive 120-Ticket Board */}
        <TicketBoard
          tickets={tickets}
          raffleState={raffleState}
          user={user}
          myReservations={myReservations}
        />

        {/* Live Virtual Roulette */}
        <PixelRoulette
          raffleState={raffleState}
          tickets={tickets}
          trophyImageSrc={TROPHY_IMG}
        />

        {/* Organizer Admin Panel (Only visible to verified admin) */}
        {isAdmin && (
          <AdminPanel
            raffleState={raffleState}
            tickets={tickets}
            reservations={reservations}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t-2 border-[#232e4d] bg-[#0b0f1c] py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-pixel text-amber-400">Pixel Rifa PC</span>
            <span aria-hidden="true">·</span>
            <span>Rifa solidaria Arquitectura 9.º semestre · 120 números · $20.000 COP</span>
          </div>

          <div className="flex items-center gap-4">
            {user ? (
              <div className="flex items-center gap-3">
                <span className="text-slate-300 truncate max-w-[200px]">
                  {user.email}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Cerrar sesión
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center gap-1.5 text-slate-300 hover:text-amber-400 cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                Acceso Organizador
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
