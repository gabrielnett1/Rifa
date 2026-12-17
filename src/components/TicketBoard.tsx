import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  Check,
  Copy,
  Dices,
  ExternalLink,
  ImagePlus,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  formatCop,
  formatTicketId,
  TICKET_PRICE_COP,
  VALIDATION_LIMITS,
  type PaymentMethod,
  type RaffleState,
  type RaffleTicket,
  type Reservation,
} from '../types';
import { compressReceiptImage } from '../utils/imageCompress';
import { pixelSound } from '../utils/sound';

interface TicketBoardProps {
  tickets: RaffleTicket[];
  raffleState: RaffleState;
  user: User | null;
  myReservations: Reservation[];
}

type FilterMode = 'all' | 'available' | 'reserved' | 'paid';

const LOCAL_RES_STORAGE_KEY = 'pixel_rifa_guest_reservations';

interface LocalGuestReservation {
  id: string;
  buyerName: string;
  ticketNumbers: number[];
  totalCop: number;
  paymentMethod: PaymentMethod;
}

export function TicketBoard({
  tickets,
  raffleState,
  user,
  myReservations,
}: TicketBoardProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [inspectedTicket, setInspectedTicket] = useState<RaffleTicket | null>(null);
  const [muted, setMuted] = useState(false);

  // Reservation form state
  const [buyerName, setBuyerName] = useState(user?.displayName?.slice(0, 40) || '');
  const [whatsapp, setWhatsapp] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Nequi');
  const [notes, setNotes] = useState('');
  const [receiptImage, setReceiptImage] = useState<{
    imageDataUrl: string;
    fileName: string;
  } | null>(null);
  const [compressingReceipt, setCompressingReceipt] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [guestReservations, setGuestReservations] = useState<LocalGuestReservation[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_RES_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as LocalGuestReservation[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_RES_STORAGE_KEY, JSON.stringify(guestReservations.slice(0, 10)));
    } catch {
      // Ignore storage quota errors
    }
  }, [guestReservations]);

  const counts = useMemo(() => {
    let available = 0;
    let reserved = 0;
    let paid = 0;
    for (const t of tickets) {
      if (t.status === 'available') available++;
      else if (t.status === 'reserved') reserved++;
      else paid++;
    }
    return { available, reserved, paid };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      if (filter !== 'all' && t.status !== filter) return false;
      if (!q) return true;
      const padded = formatTicketId(t.number);
      return (
        padded.includes(q) ||
        String(t.number) === q ||
        t.holder.toLowerCase().includes(q)
      );
    });
  }, [tickets, filter, searchQuery]);

  const toggleSound = () => {
    const next = !muted;
    setMuted(next);
    pixelSound.setMuted(next);
  };

  const handleTicketClick = (ticket: RaffleTicket) => {
    setFeedback(null);
    if (ticket.status !== 'available') {
      setInspectedTicket(ticket);
      pixelSound.playDeselect();
      return;
    }
    setInspectedTicket(null);
    setSelectedNumbers((prev) => {
      if (prev.includes(ticket.number)) {
        pixelSound.playDeselect();
        return prev.filter((n) => n !== ticket.number);
      }
      if (prev.length >= VALIDATION_LIMITS.MAX_TICKETS_PER_RESERVATION) {
        setFeedback({
          type: 'err',
          text: `Puedes reservar hasta ${VALIDATION_LIMITS.MAX_TICKETS_PER_RESERVATION} boletas por solicitud.`,
        });
        return prev;
      }
      pixelSound.playSelect();
      return [...prev, ticket.number].sort((a, b) => a - b);
    });
  };

  const handleLuckyPick = () => {
    const availablePool = tickets.filter(
      (t) => t.status === 'available' && !selectedNumbers.includes(t.number)
    );
    if (availablePool.length === 0) {
      setFeedback({ type: 'err', text: 'No quedan números disponibles por elegir.' });
      return;
    }
    if (selectedNumbers.length >= VALIDATION_LIMITS.MAX_TICKETS_PER_RESERVATION) {
      setFeedback({
        type: 'err',
        text: `Máximo ${VALIDATION_LIMITS.MAX_TICKETS_PER_RESERVATION} números por reserva.`,
      });
      return;
    }
    const pick = availablePool[Math.floor(Math.random() * availablePool.length)];
    pixelSound.playSelect();
    setSelectedNumbers((prev) => [...prev, pick.number].sort((a, b) => a - b));
    setInspectedTicket(null);
    setFeedback(null);
  };

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard denied silently
    }
  };

  const totalSelectedCop = selectedNumbers.length * TICKET_PRICE_COP;

  const whatsappSummaryMessage = useMemo(() => {
    const nums = selectedNumbers.map((n) => `#${formatTicketId(n)}`).join(', ');
    const namePart = buyerName.trim() ? ` Mi nombre es ${buyerName.trim()}.` : '';
    return `Hola! Quiero participar en la Rifa Pro Fondos PC.${namePart} Elegí ${
      selectedNumbers.length === 1 ? 'el número' : 'los números'
    }: ${nums || '(por definir)'} (${formatCop(totalSelectedCop)}) por ${paymentMethod}.`;
  }, [selectedNumbers, buyerName, totalSelectedCop, paymentMethod]);

  const cleanWhatsappDigits = raffleState.whatsappNumber.replace(/\D/g, '');
  const whatsappUrl = cleanWhatsappDigits
    ? `https://wa.me/${cleanWhatsappDigits}?text=${encodeURIComponent(whatsappSummaryMessage)}`
    : '';

  const handleOnlineReservation = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (selectedNumbers.length === 0) {
      setFeedback({ type: 'err', text: 'Selecciona al menos un número en el tablero.' });
      return;
    }

    const cleanName = buyerName.trim().slice(0, VALIDATION_LIMITS.HOLDER_MAX);
    const cleanPhone = whatsapp.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX);
    const cleanNotes = notes.trim().slice(0, VALIDATION_LIMITS.NOTE_MAX);

    if (cleanName.length < 2) {
      setFeedback({ type: 'err', text: 'Escribe tu nombre o alias (mínimo 2 caracteres).' });
      return;
    }

    // Verify locally that selected tickets are still available
    const unavailable = selectedNumbers.filter((n) => {
      const t = tickets.find((item) => item.number === n);
      return !t || t.status !== 'available';
    });
    if (unavailable.length > 0) {
      setFeedback({
        type: 'err',
        text: `Los números ${unavailable.map((n) => `#${formatTicketId(n)}`).join(', ')} ya fueron tomados.`,
      });
      setSelectedNumbers((prev) => prev.filter((n) => !unavailable.includes(n)));
      return;
    }

    setSubmitting(true);
    const resRef = doc(collection(db, 'reservations'));
    const resId = resRef.id;
    const isVerifiedAccount = Boolean(user && user.emailVerified);

    try {
      const batch = writeBatch(db);
      batch.set(resRef, {
        id: resId,
        buyerUid: isVerifiedAccount && user ? user.uid : 'guest',
        buyerName: cleanName,
        buyerEmail:
          isVerifiedAccount && user
            ? (user.email || '').slice(0, VALIDATION_LIMITS.EMAIL_MAX)
            : '',
        whatsapp: cleanPhone,
        ticketNumbers: selectedNumbers,
        totalCop: selectedNumbers.length * TICKET_PRICE_COP,
        paymentMethod,
        status: 'pending',
        notes: cleanNotes,
        hasReceipt: Boolean(receiptImage),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (receiptImage) {
        batch.set(doc(db, 'receipts', resId), {
          reservationId: resId,
          imageDataUrl: receiptImage.imageDataUrl,
          fileName: receiptImage.fileName,
          createdAt: serverTimestamp(),
        });
      }

      for (const num of selectedNumbers) {
        const ticketId = formatTicketId(num);
        const ticketRef = doc(db, 'tickets', ticketId);
        batch.set(ticketRef, {
          number: num,
          status: 'reserved',
          holder: cleanName,
          reservationId: resId,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      pixelSound.playFanfare();
      if (!isVerifiedAccount) {
        setGuestReservations((prev) => [
          {
            id: resId,
            buyerName: cleanName,
            ticketNumbers: selectedNumbers,
            totalCop: selectedNumbers.length * TICKET_PRICE_COP,
            paymentMethod,
          },
          ...prev,
        ]);
      }
      setSelectedNumbers([]);
      setNotes('');
      setReceiptImage(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFeedback({
        type: 'ok',
        text: receiptImage
          ? 'Tus boletas y la captura del pago quedaron registradas. El organizador revisará tu comprobante para confirmarlas.'
          : 'Tus boletas quedaron apartadas con tu nombre en el tablero. Realiza tu transferencia y envía el comprobante para confirmar el pago.',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `reservations/${resId}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelMyReservation = async (res: Reservation) => {
    if (!user || res.status !== 'pending') return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'reservations', res.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setFeedback({
        type: 'ok',
        text: 'Solicitud cancelada. El organizador liberará los números si aún no realizaste el pago.',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reservations/${res.id}`);
    }
  };

  return (
    <section id="numeros" className="py-16 border-t border-[#232e4d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-data text-amber-400 mb-2">
              Tablero oficial · 001 al 120 · $20.000 COP c/u
            </p>
            <h2 className="font-pixel text-2xl sm:text-3xl text-slate-100 text-balance">
              Elige tus números
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-data text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 bg-[#1c253d] border border-[#4a5c8a] inline-block" />
              Disponible ({counts.available})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 bg-amber-950 border border-amber-500 inline-block" />
              Reservado ({counts.reserved})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 bg-emerald-950 border border-emerald-500 inline-block" />
              Pagado ({counts.paid})
            </span>
          </div>
        </div>

        {/* Toolbar */}
        <div className="pixel-panel p-4 mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `Todos (${tickets.length})`],
                ['available', `Disponibles (${counts.available})`],
                ['reserved', `Reservados (${counts.reserved})`],
                ['paid', `Pagados (${counts.paid})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  filter === key
                    ? 'bg-amber-500 text-[#0f1424] border-[#070a12]'
                    : 'bg-[#11172a] text-slate-300 border-[#2d3b61] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar # o nombre..."
                className="w-full sm:w-48 bg-[#0b0f1c] border-2 border-[#324066] focus:border-amber-400 outline-none pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <button
              type="button"
              onClick={handleLuckyPick}
              className="pixel-btn inline-flex items-center gap-1.5 bg-[#253256] hover:bg-[#31416f] text-slate-100 text-xs font-semibold px-3 py-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Dices className="w-4 h-4 text-amber-400" />
              Número al azar
            </button>

            <button
              type="button"
              onClick={toggleSound}
              aria-label={muted ? 'Activar sonido 8-bit' : 'Silenciar sonido 8-bit'}
              className="pixel-btn inline-flex items-center gap-1.5 bg-[#11172a] text-slate-300 hover:text-white text-xs font-semibold px-3 py-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-slate-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
              Sonido
            </button>
          </div>
        </div>

        {/* Inspected Taken Ticket Banner */}
        {inspectedTicket && (
          <div className="mb-6 bg-[#141c33] border-2 border-[#3b4d7c] p-4 flex items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-data font-bold text-amber-400">
                Boleta #{formatTicketId(inspectedTicket.number)}
              </span>
              <span className="text-slate-500">/</span>
              <span className="text-slate-200">
                Estado:{' '}
                <strong>
                  {inspectedTicket.status === 'paid' ? 'Pagado y confirmado' : 'Reservado (pendiente de pago)'}
                </strong>
              </span>
              <span className="text-slate-500">/</span>
              <span className="text-slate-300">
                Participante: <strong>{inspectedTicket.holder || 'Reservado'}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setInspectedTicket(null)}
              aria-label="Cerrar detalle de boleta"
              className="text-slate-400 hover:text-white p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* 120-Ticket Grid */}
          <div className="lg:col-span-8 pixel-panel p-4 sm:p-5">
            {filteredTickets.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                No hay boletas que coincidan con tu búsqueda o filtro actual.
              </div>
            ) : (
              <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
                {filteredTickets.map((ticket) => {
                  const isSelected = selectedNumbers.includes(ticket.number);
                  const isAvailable = ticket.status === 'available';
                  const isPaid = ticket.status === 'paid';
                  const isReserved = ticket.status === 'reserved';

                  let cellClasses =
                    'bg-[#11172a] border-[#324066] text-slate-200 hover:border-amber-400 hover:bg-[#1a2340]';
                  let subLabel = 'LIBRE';

                  if (isSelected) {
                    cellClasses =
                      'bg-amber-500 border-[#070a12] text-[#0f1424] shadow-[2px_2px_0px_0px_#070a12] -translate-y-0.5';
                    subLabel = 'TUYO';
                  } else if (isPaid) {
                    cellClasses =
                      'bg-emerald-950/60 border-emerald-600/80 text-emerald-300';
                    subLabel = 'PAGADO';
                  } else if (isReserved) {
                    cellClasses =
                      'bg-amber-950/50 border-amber-600/70 text-amber-300';
                    subLabel = 'RESERV';
                  }

                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => handleTicketClick(ticket)}
                      title={
                        isAvailable
                          ? `Boleta #${formatTicketId(ticket.number)} disponible`
                          : `Boleta #${formatTicketId(ticket.number)} · ${ticket.holder || 'Ocupada'}`
                      }
                      className={`min-h-[50px] border-2 px-1 py-1.5 flex flex-col items-center justify-center transition-transform duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 ${cellClasses}`}
                    >
                      <span className="font-data text-sm font-bold leading-none">
                        {formatTicketId(ticket.number)}
                      </span>
                      <span className="text-[9px] font-data tracking-tight mt-1 opacity-85 leading-none flex items-center gap-0.5">
                        {isSelected && <Check className="w-2.5 h-2.5" />}
                        {subLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Checkout & Payment Info Panel */}
          <aside className="lg:col-span-4 space-y-6">
            <div className="pixel-panel-elevated p-5 space-y-5">
              <div className="flex items-center justify-between border-b border-[#2c3a5e] pb-3">
                <h3 className="font-pixel text-base text-slate-100">
                  Tu Reserva
                </h3>
                {selectedNumbers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedNumbers([])}
                    className="text-xs text-slate-400 hover:text-amber-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Limpiar
                  </button>
                )}
              </div>

              {selectedNumbers.length === 0 ? (
                <p className="text-sm text-slate-400 leading-relaxed">
                  Haz clic en uno o más números disponibles del tablero (o usa{' '}
                  <strong className="text-slate-200">Número al azar</strong>) para calcular tu total y apartar tus boletas.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {selectedNumbers.map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => handleTicketClick({ id: formatTicketId(num), number: num, status: 'available', holder: '', reservationId: '' })}
                        className="font-data text-xs font-bold bg-amber-500 text-[#0f1424] px-2.5 py-1 border border-[#070a12] inline-flex items-center gap-1 cursor-pointer"
                      >
                        #{formatTicketId(num)}
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                  <div className="bg-[#0b0f1c] border border-[#2c3a5e] p-3 flex items-center justify-between">
                    <span className="text-xs text-slate-400">
                      {selectedNumbers.length}{' '}
                      {selectedNumbers.length === 1 ? 'boleta' : 'boletas'}
                    </span>
                    <span className="font-data text-lg font-bold text-amber-400">
                      {formatCop(totalSelectedCop)}
                    </span>
                  </div>
                </div>
              )}

              {/* Payment details */}
              <div className="bg-[#101628] border border-[#2c3a5e] p-4 space-y-3 text-xs">
                <p className="font-semibold text-slate-100">Datos para transferir</p>

                <div className="flex flex-col items-center gap-2.5">
                  <div className="w-44 h-44 bg-white p-2 border-2 border-[#324066]">
                    <img
                      src="/assets/qr_pago.png"
                      alt="Código QR Bre-B para transferir a la llave @plata3014824649"
                      className="w-full h-full object-contain pixelated-img"
                    />
                  </div>

                  <div className="w-full bg-[#0b0f1c] border border-[#2c3a5e] px-3 py-2 flex items-center justify-between gap-2">
                    <span className="font-data text-sm font-bold text-amber-400">
                      @plata3014824649
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('llave', '@plata3014824649')}
                      className="text-amber-400 hover:text-amber-300 font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedField === 'llave' ? 'Copiado' : 'Copiar llave'}
                    </button>
                  </div>

                  <p className="text-center text-xs text-slate-300">
                    A nombre de:{' '}
                    <strong className="font-data text-white">
                      Jen***** Dan**** Cha*****
                    </strong>
                  </p>
                </div>

                <p className="text-slate-300 leading-relaxed border-t border-[#222d4a] pt-2.5">
                  Esta es la llave a la cual pueden transferir desde Nequi o cualquier otro medio de pago ya que no he podido recuperar mi Nequi aún.
                </p>

                {raffleState.nequiNumber && !raffleState.nequiNumber.startsWith('Por confirmar') && (
                  <div className="flex items-center justify-between gap-2 text-slate-300 pt-1">
                    <span>Nequi: <strong className="font-data text-white">{raffleState.nequiNumber}</strong></span>
                    <button
                      type="button"
                      onClick={() => handleCopy('nequi', raffleState.nequiNumber)}
                      className="text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedField === 'nequi' ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                )}

                {raffleState.daviplataNumber && !raffleState.daviplataNumber.startsWith('Por confirmar') && (
                  <div className="flex items-center justify-between gap-2 text-slate-300">
                    <span>Daviplata: <strong className="font-data text-white">{raffleState.daviplataNumber}</strong></span>
                    <button
                      type="button"
                      onClick={() => handleCopy('daviplata', raffleState.daviplataNumber)}
                      className="text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedField === 'daviplata' ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                )}
              </div>

              {/* Online Reservation Form */}
              <form onSubmit={handleOnlineReservation} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nombre o Alias en Twitter o Instagram (como quieras ser guardado)
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.HOLDER_MAX}
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="Ej. Camila R. o @tu_usuario"
                    className="w-full bg-[#0b0f1c] border-2 border-[#324066] focus:border-amber-400 outline-none px-3 py-2 text-sm text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      WhatsApp (opcional)
                    </label>
                    <input
                      type="tel"
                      maxLength={VALIDATION_LIMITS.PHONE_MAX}
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      placeholder="300 123 4567"
                      className="w-full bg-[#0b0f1c] border-2 border-[#324066] focus:border-amber-400 outline-none px-3 py-2 text-sm text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Medio de pago
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full bg-[#0b0f1c] border-2 border-[#324066] focus:border-amber-400 outline-none px-3 py-2 text-sm text-slate-100"
                    >
                      <option value="Nequi">Nequi</option>
                      <option value="Daviplata">Daviplata</option>
                      <option value="Bancolombia">Bancolombia</option>
                      <option value="Efectivo">Efectivo</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nota o referencia (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.NOTE_MAX}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ej. Te envío comprobante ya"
                    className="w-full bg-[#0b0f1c] border-2 border-[#324066] focus:border-amber-400 outline-none px-3 py-2 text-sm text-slate-100"
                  />
                </div>

                {/* Upload Payment Screenshot */}
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setFeedback(null);
                      setCompressingReceipt(true);
                      try {
                        const compressed = await compressReceiptImage(file);
                        setReceiptImage(compressed);
                      } catch (err) {
                        setFeedback({
                          type: 'err',
                          text:
                            err instanceof Error
                              ? err.message
                              : 'No se pudo cargar la captura del pago.',
                        });
                      } finally {
                        setCompressingReceipt(false);
                      }
                    }}
                    className="hidden"
                  />

                  {!receiptImage ? (
                    <button
                      type="button"
                      disabled={compressingReceipt}
                      onClick={() => fileInputRef.current?.click()}
                      className="pixel-btn w-full bg-[#253256] hover:bg-[#31416f] disabled:opacity-50 text-slate-100 text-xs font-semibold px-4 py-2.5 inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <ImagePlus className="w-4 h-4 text-sky-400" />
                      {compressingReceipt
                        ? 'Procesando captura...'
                        : 'Subir captura del pago (opcional)'}
                    </button>
                  ) : (
                    <div className="bg-[#0b0f1c] border-2 border-emerald-500/80 p-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={receiptImage.imageDataUrl}
                          alt="Vista previa de captura del pago"
                          className="w-11 h-11 object-cover border border-[#324066] shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-emerald-400">
                            Captura adjunta
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {receiptImage.fileName}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setReceiptImage(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        aria-label="Quitar captura"
                        className="text-slate-400 hover:text-rose-400 p-1 cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {feedback && (
                  <div
                    role="status"
                    className={`p-3 text-xs border ${
                      feedback.type === 'ok'
                        ? 'bg-emerald-950/60 border-emerald-500 text-emerald-200'
                        : 'bg-rose-950/60 border-rose-500 text-rose-200'
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || compressingReceipt || selectedNumbers.length === 0}
                  className="pixel-btn w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0f1424] font-bold text-sm px-4 py-3 cursor-pointer whitespace-nowrap"
                >
                  {submitting ? 'Apartando boletas...' : 'Apartar boletas ahora'}
                </button>
              </form>

              {/* Alternative Copy / WhatsApp Direct */}
              <div className="pt-2 border-t border-[#2c3a5e] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy('msg', whatsappSummaryMessage)}
                  disabled={selectedNumbers.length === 0}
                  className="text-xs text-slate-300 hover:text-amber-400 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedField === 'msg' ? 'Mensaje copiado' : 'Copiar mensaje'}
                </button>

                {whatsappUrl && selectedNumbers.length > 0 && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1.5"
                  >
                    Enviar por WhatsApp
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>

            {/* Guest Reservations in localStorage */}
            {!user && guestReservations.length > 0 && (
              <div className="pixel-panel p-5 space-y-3">
                <h4 className="font-pixel text-sm text-slate-100">
                  Tus reservas ({guestReservations.length})
                </h4>
                <div className="space-y-2.5">
                  {guestReservations.map((res) => {
                    const liveTickets = res.ticketNumbers.map((n) =>
                      tickets.find((t) => t.number === n)
                    );
                    const allPaid = liveTickets.every((t) => t?.status === 'paid');
                    const anyAvailable = liveTickets.some((t) => t?.status === 'available');
                    return (
                      <div
                        key={res.id}
                        className="bg-[#0b0f1c] border border-[#2c3a5e] p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-data font-bold text-amber-400">
                            {res.ticketNumbers.map((n) => `#${formatTicketId(n)}`).join(', ')}
                          </span>
                          <span
                            className={`font-semibold ${
                              allPaid
                                ? 'text-emerald-400'
                                : anyAvailable
                                  ? 'text-slate-400'
                                  : 'text-amber-300'
                            }`}
                          >
                            {allPaid
                              ? 'Pagado y confirmado'
                              : anyAvailable
                                ? 'Liberado'
                                : 'Reservado (pend. pago)'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-400">
                          <span className="font-data">
                            {res.buyerName} · {formatCop(res.totalCop)}
                          </span>
                          <span>{res.paymentMethod}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Authenticated User's Reservations */}
            {user && myReservations.length > 0 && (
              <div className="pixel-panel p-5 space-y-3">
                <h4 className="font-pixel text-sm text-slate-100">
                  Tus reservas ({myReservations.length})
                </h4>
                <div className="space-y-2.5">
                  {myReservations.map((res) => (
                    <div
                      key={res.id}
                      className="bg-[#0b0f1c] border border-[#2c3a5e] p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-data font-bold text-amber-400">
                          {res.ticketNumbers.map((n) => `#${formatTicketId(n)}`).join(', ')}
                        </span>
                        <span
                          className={`font-semibold ${
                            res.status === 'confirmed'
                              ? 'text-emerald-400'
                              : res.status === 'cancelled'
                                ? 'text-slate-500'
                                : 'text-amber-300'
                          }`}
                        >
                          {res.status === 'confirmed'
                            ? 'Confirmado'
                            : res.status === 'cancelled'
                              ? 'Cancelado'
                              : 'Pendiente pago'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-400">
                        <span className="font-data">{formatCop(res.totalCop)} · {res.paymentMethod}</span>
                        {res.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleCancelMyReservation(res)}
                            className="text-rose-400 hover:text-rose-300 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
