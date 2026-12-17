import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, RotateCcw, Trophy } from 'lucide-react';
import { formatTicketId, type RaffleState, type RaffleTicket } from '../types';
import { pixelSound } from '../utils/sound';

interface PixelRouletteProps {
  raffleState: RaffleState;
  tickets: RaffleTicket[];
  trophyImageSrc: string;
}

const SLICE_PALETTE = [
  '#1E293B',
  '#263554',
  '#1E3A8A',
  '#1D4ED8',
  '#334155',
  '#273552',
];

export function PixelRoulette({
  raffleState,
  tickets,
  trophyImageSrc,
}: PixelRouletteProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<number | null>(null);
  const lastSpinIdRef = useRef<string>('');
  const currentAngleRef = useRef<number>(0);

  const [isDemoSpinning, setIsDemoSpinning] = useState(false);
  const [isLiveSpinning, setIsLiveSpinning] = useState(false);
  const [pointerTicket, setPointerTicket] = useState<RaffleTicket | null>(null);
  const [demoWinner, setDemoWinner] = useState<RaffleTicket | null>(null);
  const [trophyImgFailed, setTrophyImgFailed] = useState(false);

  const paidTickets = useMemo(
    () => tickets.filter((t) => t.status === 'paid'),
    [tickets]
  );

  const availableCount = useMemo(
    () => tickets.filter((t) => t.status === 'available').length,
    [tickets]
  );

  // Always show all 120 numbers on the wheel (including paid and reserved)
  // so participants can spin freely to pick a number; exclude 1st winner only during 2nd official spin
  const wheelEntries = useMemo(() => {
    const isOfficialSecond =
      (raffleState.status === 'spinning_second' || raffleState.status === 'completed') &&
      raffleState.rouletteTargetPrize === 2 &&
      raffleState.firstWinnerNumber > 0;

    if (isOfficialSecond) {
      return tickets.filter((t) => t.number !== raffleState.firstWinnerNumber);
    }
    return tickets;
  }, [
    tickets,
    raffleState.status,
    raffleState.rouletteTargetPrize,
    raffleState.firstWinnerNumber,
  ]);

  const drawWheel = (angleRad: number, entries: RaffleTicket[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const center = size / 2;
    const radius = center - 22;
    const count = Math.max(entries.length, 1);
    const sliceAngle = (Math.PI * 2) / count;

    ctx.clearRect(0, 0, size, size);

    // Outer pixel-style bezel
    ctx.fillStyle = '#070a12';
    ctx.beginPath();
    ctx.arc(center, center, radius + 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#324066';
    ctx.beginPath();
    ctx.arc(center, center, radius + 10, 0, Math.PI * 2);
    ctx.fill();

    // Draw slices
    for (let i = 0; i < count; i++) {
      const start = angleRad + i * sliceAngle - Math.PI / 2;
      const end = start + sliceAngle;
      const ticket = entries[i];

      let fill = SLICE_PALETTE[i % SLICE_PALETTE.length];
      if (ticket?.status === 'paid') {
        fill = i % 2 === 0 ? '#065F46' : '#047857';
      } else if (ticket?.status === 'reserved') {
        fill = i % 2 === 0 ? '#92400E' : '#B45309';
      }

      ctx.beginPath();
      ctx.moveTo(center, center);
      ctx.arc(center, center, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.strokeStyle = '#0f1424';
      ctx.lineWidth = count > 60 ? 1 : 1.5;
      ctx.stroke();

      // Draw readable numbers on rim (sparse if 120 slices, every slice if <= 40)
      const step = count > 80 ? 5 : count > 40 ? 2 : 1;
      if (ticket && (i % step === 0 || count <= 40)) {
        ctx.save();
        ctx.translate(center, center);
        ctx.rotate(start + sliceAngle / 2);
        ctx.fillStyle = '#F8FAFC';
        ctx.font = count > 60 ? 'bold 10px "IBM Plex Mono", monospace' : 'bold 12px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatTicketId(ticket.number), radius - 10, 0);
        ctx.restore();
      }
    }

    // Rim pixel lights (24 pegs)
    const pegCount = 24;
    for (let p = 0; p < pegCount; p++) {
      const pegAngle = (p / pegCount) * Math.PI * 2;
      const px = center + Math.cos(pegAngle) * (radius + 5);
      const py = center + Math.sin(pegAngle) * (radius + 5);
      ctx.fillStyle = p % 2 === 0 ? '#F59E0B' : '#38BDF8';
      ctx.fillRect(Math.round(px - 3), Math.round(py - 3), 6, 6);
    }

    // Center pixel hub
    ctx.fillStyle = '#0f1424';
    ctx.beginPath();
    ctx.arc(center, center, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#F59E0B';
    ctx.font = 'bold 13px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RIFA', center, center);

    // Determine which slice is currently under the 12 o'clock pointer
    const normalized = (((-angleRad) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const activeIndex = Math.floor(normalized / sliceAngle) % count;
    if (entries[activeIndex]) {
      setPointerTicket((prev) =>
        prev?.number === entries[activeIndex].number ? prev : entries[activeIndex]
      );
    }
  };

  // Redraw whenever wheelEntries change and not spinning
  useEffect(() => {
    if (!isDemoSpinning && !isLiveSpinning) {
      drawWheel(currentAngleRef.current, wheelEntries);
    }
  }, [wheelEntries, isDemoSpinning, isLiveSpinning]);

  const animateSpinToNumber = (
    targetNumber: number,
    durationMs: number,
    entries: RaffleTicket[],
    onDone: (winner: RaffleTicket | null) => void
  ) => {
    if (animRef.current) {
      cancelAnimationFrame(animRef.current);
    }
    const count = Math.max(entries.length, 1);
    const sliceAngle = (Math.PI * 2) / count;
    let targetIdx = entries.findIndex((t) => t.number === targetNumber);
    if (targetIdx < 0) targetIdx = 0;

    // Land dead center of targetIdx under 12 o'clock pointer
    const targetModAngle = -(targetIdx + 0.5) * sliceAngle;
    const startAngle = currentAngleRef.current;
    const extraSpins = Math.PI * 2 * 7; // 7 full rotations
    const normalizedStart = ((startAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const normalizedTarget = ((targetModAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const deltaMod = ((normalizedTarget - normalizedStart) + Math.PI * 2) % (Math.PI * 2);
    const totalDelta = extraSpins + deltaMod;

    const startTime = performance.now();
    let lastPegIdx = -1;

    const frame = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / durationMs, 1);
      // Quintic ease-out for authentic heavy roulette deceleration
      const eased = 1 - Math.pow(1 - t, 4);
      const angle = startAngle + totalDelta * eased;
      currentAngleRef.current = angle;

      drawWheel(angle, entries);

      const normalized = (((-angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const pegIdx = Math.floor(normalized / sliceAngle);
      if (pegIdx !== lastPegIdx && t < 0.99) {
        lastPegIdx = pegIdx;
        pixelSound.playTick();
      }

      if (t < 1) {
        animRef.current = requestAnimationFrame(frame);
      } else {
        pixelSound.playFanfare();
        onDone(entries[targetIdx] ?? null);
      }
    };

    animRef.current = requestAnimationFrame(frame);
  };

  // Sync official live spin from Firestore
  useEffect(() => {
    const spinId = raffleState.rouletteActiveSpinId;
    if (!spinId || spinId === lastSpinIdRef.current) return;
    if (
      raffleState.status !== 'spinning_first' &&
      raffleState.status !== 'spinning_second'
    ) {
      lastSpinIdRef.current = spinId;
      return;
    }

    lastSpinIdRef.current = spinId;
    setIsLiveSpinning(true);
    setDemoWinner(null);

    const remainingMs = Math.max(
      1800,
      raffleState.rouletteStartedAtMs + raffleState.rouletteDurationMs - Date.now()
    );

    animateSpinToNumber(
      raffleState.rouletteWinningNumber,
      Math.min(remainingMs, raffleState.rouletteDurationMs),
      wheelEntries,
      () => {
        setIsLiveSpinning(false);
      }
    );
  }, [
    raffleState.rouletteActiveSpinId,
    raffleState.status,
    raffleState.rouletteWinningNumber,
    raffleState.rouletteStartedAtMs,
    raffleState.rouletteDurationMs,
    wheelEntries,
  ]);

  useEffect(() => {
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, []);

  const handleDemoSpin = () => {
    if (isDemoSpinning || isLiveSpinning || wheelEntries.length === 0) return;
    setIsDemoSpinning(true);
    setDemoWinner(null);
    const randomTicket = wheelEntries[Math.floor(Math.random() * wheelEntries.length)];
    animateSpinToNumber(randomTicket.number, 4600, wheelEntries, (winner) => {
      setIsDemoSpinning(false);
      setDemoWinner(winner);
    });
  };

  const isAnySpinning = isDemoSpinning || isLiveSpinning;
  const activePoolLabel = `${wheelEntries.length} números en rueda (${availableCount} disp. · ${paidTickets.length} pagadas)`;

  return (
    <section id="ruleta" className="py-16 border-t border-[#232e4d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-data text-sky-400 mb-2">
              Sorteo virtual transparente · Participantes conectados
            </p>
            <h2 className="font-pixel text-2xl sm:text-3xl text-slate-100 text-balance">
              Ruleta en Vivo
            </h2>
          </div>
          <p className="text-sm text-slate-400 max-w-md">
            Están cargados los 120 números (disponibles, reservados y pagados). Gira la ruleta para inspirarte y elegir tu número; al venderse todos haremos el sorteo oficial en tiempo real.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left: Interactive Pixel Canvas Wheel */}
          <div className="lg:col-span-7 pixel-panel p-6 flex flex-col items-center justify-between gap-5">
            <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs font-data text-slate-400">
              <span>{activePoolLabel}</span>
              <span>
                {isLiveSpinning
                  ? 'Sorteo oficial en curso'
                  : isDemoSpinning
                    ? 'Giro de prueba en curso'
                    : 'Listo para girar'}
              </span>
            </div>

            {/* Live Pointer Number Readout */}
            <div className="w-full bg-[#0b0f1c] border-2 border-[#324066] px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-400 shrink-0">Apuntando a:</span>
              <span className="font-data text-base sm:text-xl font-bold text-amber-400 truncate">
                #{pointerTicket ? formatTicketId(pointerTicket.number) : '001'}
                {pointerTicket?.holder
                  ? ` · ${pointerTicket.holder}`
                  : pointerTicket?.status === 'available'
                    ? ' · Disponible'
                    : pointerTicket?.status === 'reserved'
                      ? ' · Reservado'
                      : ''}
              </span>
            </div>

            {/* Pointer + Canvas */}
            <div className="relative flex flex-col items-center">
              <div
                aria-hidden="true"
                className="w-0 h-0 border-l-[12px] border-l-transparent border-r-[12px] border-r-transparent border-t-[20px] border-t-amber-400 -mb-2 z-10 drop-shadow-[0_2px_0_#070a12]"
              />
              <canvas
                ref={canvasRef}
                width={420}
                height={420}
                className="w-full max-w-[360px] sm:max-w-[400px] aspect-square"
              />
            </div>

            {/* Wheel color legend */}
            <div className="w-full flex flex-wrap items-center justify-center gap-4 text-[11px] font-data text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-[#1D4ED8] border border-slate-500 inline-block" />
                Disponible
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-[#B45309] border border-amber-400 inline-block" />
                Reservada
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-[#047857] border border-emerald-400 inline-block" />
                Pagada
              </span>
            </div>

            <div className="w-full flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#263253]">
              <button
                type="button"
                onClick={handleDemoSpin}
                disabled={isAnySpinning}
                className="pixel-btn inline-flex items-center gap-2 bg-[#253256] hover:bg-[#2f3f6b] disabled:opacity-50 text-slate-100 font-semibold text-sm px-4 py-2.5 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 text-amber-400" />
                {isDemoSpinning ? 'Girando demo...' : 'Girar ruleta (Demo)'}
              </button>

              {demoWinner && !isLiveSpinning && (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span
                    className={`font-data font-bold ${
                      demoWinner.status === 'available'
                        ? 'text-sky-400'
                        : demoWinner.status === 'paid'
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                    }`}
                  >
                    #{formatTicketId(demoWinner.number)} ·{' '}
                    {demoWinner.status === 'available'
                      ? 'Disponible para elegir'
                      : demoWinner.status === 'paid'
                        ? `Pagado (${demoWinner.holder || 'Ocupado'})`
                        : `Reservado (${demoWinner.holder || 'En espera'})`}
                  </span>
                  {demoWinner.status === 'available' && (
                    <a
                      href="#tablero"
                      className="text-xs font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2"
                    >
                      Ir al tablero
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setDemoWinner(null)}
                    className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Limpiar
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right: Official Winners Podium */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            <div className="pixel-panel p-6 flex items-center gap-5">
              <div className="w-20 h-20 shrink-0 border-2 border-[#324066] bg-[#0b0f1c] overflow-hidden flex items-center justify-center">
                {!trophyImgFailed ? (
                  <img
                    src={trophyImageSrc}
                    alt="Trofeo pixel art de la rifa"
                    referrerPolicy="no-referrer"
                    onError={() => setTrophyImgFailed(true)}
                    className="w-full h-full object-cover pixelated-img"
                  />
                ) : (
                  <Trophy className="w-8 h-8 text-amber-400" />
                )}
              </div>
              <div>
                <p className="text-xs font-data text-amber-400 mb-1">
                  Reglas del sorteo en vivo
                </p>
                <h3 className="font-pixel text-base text-slate-100 mb-1">
                  Dos ganadores oficiales
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Primero giramos por los $250.000 COP + Teclado Redragon K552. Luego retiramos ese número y giramos por la PS3 chipeada con control.
                </p>
              </div>
            </div>

            {/* 1st Prize Slot */}
            <div className="pixel-panel p-6 flex-1 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between text-xs font-data text-amber-400 mb-2">
                  <span>1er Premio</span>
                  <span>$250.000 COP + Redragon K552</span>
                </div>
                {raffleState.firstWinnerNumber > 0 ? (
                  <div className="bg-[#0b0f1c] border-2 border-amber-500 p-4">
                    <div className="font-data text-2xl font-bold text-amber-400">
                      #{formatTicketId(raffleState.firstWinnerNumber)}
                    </div>
                    <div className="text-sm font-semibold text-slate-100 mt-1">
                      {raffleState.firstWinnerHolder || 'Ganador confirmado'}
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#0b0f1c] border border-[#2a3658] p-4 text-sm text-slate-400">
                    Pendiente por sortear al vender los 120 números.
                  </div>
                )}
              </div>

              <div className="border-t border-[#263253] pt-4">
                <div className="flex items-center justify-between text-xs font-data text-sky-400 mb-2">
                  <span>2do Premio</span>
                  <span>PS3 Chipeada + 1 Control</span>
                </div>
                {raffleState.secondWinnerNumber > 0 ? (
                  <div className="bg-[#0b0f1c] border-2 border-sky-400 p-4">
                    <div className="font-data text-2xl font-bold text-sky-400">
                      #{formatTicketId(raffleState.secondWinnerNumber)}
                    </div>
                    <div className="text-sm font-semibold text-slate-100 mt-1">
                      {raffleState.secondWinnerHolder || 'Ganador confirmado'}
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#0b0f1c] border border-[#2a3658] p-4 text-sm text-slate-400">
                    Pendiente por sortear después del primer ganador.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
