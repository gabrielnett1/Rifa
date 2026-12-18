import { useState, type FormEvent } from 'react';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { Check, Eye, Play, RotateCcw, Save, Settings, ShieldCheck, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  formatCop,
  formatTicketId,
  TOTAL_TICKETS,
  VALIDATION_LIMITS,
  type PaymentReceipt,
  type RaffleState,
  type RaffleTicket,
  type Reservation,
  type TicketStatus,
} from '../types';

interface AdminPanelProps {
  raffleState: RaffleState;
  tickets: RaffleTicket[];
  reservations: Reservation[];
}

type AdminTab = 'reservations' | 'tickets' | 'roulette';

function secureRandomIndex(max: number): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % max;
}

export function AdminPanel({
  raffleState,
  tickets,
  reservations,
}: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('reservations');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adminFeedback, setAdminFeedback] = useState<string | null>(null);

  // Manual ticket edit state
  const [manualNumber, setManualNumber] = useState(1);
  const [manualStatus, setManualStatus] = useState<TicketStatus>('paid');
  const [manualHolder, setManualHolder] = useState('');

  // Payment & Raffle settings state
  const [nequi, setNequi] = useState(raffleState.nequiNumber);
  const [daviplata, setDaviplata] = useState(raffleState.daviplataNumber);
  const [whatsapp, setWhatsapp] = useState(raffleState.whatsappNumber);
  const [paymentNote, setPaymentNote] = useState(raffleState.paymentNote);
  const [includeReservedInDraw, setIncludeReservedInDraw] = useState(false);
  const [viewingReceipt, setViewingReceipt] = useState<{
    res: Reservation;
    receipt: PaymentReceipt;
  } | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);
  const [confirmReleaseAll, setConfirmReleaseAll] = useState(false);
  const [confirmReleasePaidId, setConfirmReleasePaidId] = useState<string | null>(null);

  const handleViewReceipt = async (res: Reservation) => {
    setLoadingReceiptId(res.id);
    setAdminFeedback(null);
    try {
      const snap = await getDoc(doc(db, 'receipts', res.id));
      if (!snap.exists()) {
        setAdminFeedback('No se encontró la imagen del comprobante.');
        return;
      }
      setViewingReceipt({
        res,
        receipt: snap.data() as PaymentReceipt,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `receipts/${res.id}`);
    } finally {
      setLoadingReceiptId(null);
    }
  };

  const paidTickets = tickets.filter((t) => t.status === 'paid');
  const reservedTickets = tickets.filter((t) => t.status === 'reserved');
  const eligibleTickets = includeReservedInDraw
    ? tickets.filter((t) => t.status === 'paid' || t.status === 'reserved')
    : paidTickets;

  const handleConfirmReservation = async (res: Reservation) => {
    setBusyId(res.id);
    setAdminFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'reservations', res.id), {
        status: 'confirmed',
        updatedAt: serverTimestamp(),
      });
      for (const num of res.ticketNumbers) {
        batch.set(doc(db, 'tickets', formatTicketId(num)), {
          number: num,
          status: 'paid',
          holder: res.buyerName.slice(0, VALIDATION_LIMITS.HOLDER_MAX),
          reservationId: res.id,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setAdminFeedback(`Reserva de ${res.buyerName} confirmada como pagada.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `reservations/${res.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRevertReservationToPending = async (res: Reservation) => {
    setBusyId(`revert_res_${res.id}`);
    setAdminFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'reservations', res.id), {
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
      for (const num of res.ticketNumbers) {
        batch.set(doc(db, 'tickets', formatTicketId(num)), {
          number: num,
          status: 'reserved',
          holder: res.buyerName.slice(0, VALIDATION_LIMITS.HOLDER_MAX),
          reservationId: res.id,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      if (viewingReceipt?.res.id === res.id) {
        setViewingReceipt({
          ...viewingReceipt,
          res: { ...res, status: 'pending' },
        });
      }
      setAdminFeedback(
        `Pago de ${res.buyerName} revertido: sus boletas (${res.ticketNumbers.map((n) => `#${formatTicketId(n)}`).join(', ')}) volvieron a estado reservado/pendiente.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `reservations/${res.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteReceiptOnly = async (res: Reservation) => {
    setBusyId(`del_receipt_${res.id}`);
    setAdminFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'receipts', res.id));
      batch.update(doc(db, 'reservations', res.id), {
        hasReceipt: false,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      if (viewingReceipt?.res.id === res.id) {
        setViewingReceipt(null);
      }
      setAdminFeedback(`Captura de ${res.buyerName} eliminada.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `receipts/${res.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteReservationAndRelease = async (res: Reservation) => {
    setBusyId(res.id);
    setAdminFeedback(null);
    try {
      const batch = writeBatch(db);
      if (res.status !== 'confirmed') {
        for (const num of res.ticketNumbers) {
          const live = tickets.find((t) => t.number === num);
          if (!live || live.reservationId === res.id || res.status === 'pending') {
            batch.set(doc(db, 'tickets', formatTicketId(num)), {
              number: num,
              status: 'available',
              holder: '',
              reservationId: '',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      batch.delete(doc(db, 'receipts', res.id));
      batch.delete(doc(db, 'reservations', res.id));
      await batch.commit();
      if (viewingReceipt?.res.id === res.id) {
        setViewingReceipt(null);
      }
      setAdminFeedback(
        res.status === 'confirmed'
          ? `Registro y captura de ${res.buyerName} eliminados.`
          : `Reserva y captura de ${res.buyerName} eliminadas; boletas liberadas en el tablero.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `reservations/${res.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleReleaseSingleTicket = async (ticket: RaffleTicket) => {
    setBusyId(`release_${ticket.id}`);
    setAdminFeedback(null);
    try {
      await setDoc(doc(db, 'tickets', ticket.id), {
        number: ticket.number,
        status: 'available',
        holder: '',
        reservationId: '',
        updatedAt: serverTimestamp(),
      });
      setAdminFeedback(`Boleta #${ticket.id} liberada nuevamente como disponible.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `tickets/${ticket.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRevertTicketToReserved = async (ticket: RaffleTicket) => {
    setBusyId(`revert_ticket_${ticket.id}`);
    setAdminFeedback(null);
    try {
      await setDoc(doc(db, 'tickets', ticket.id), {
        number: ticket.number,
        status: 'reserved',
        holder: ticket.holder.slice(0, VALIDATION_LIMITS.HOLDER_MAX),
        reservationId: ticket.reservationId || '',
        updatedAt: serverTimestamp(),
      });
      setAdminFeedback(
        `Boleta #${ticket.id} revertida de "pagada" a "reservada" (pendiente por pago).`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `tickets/${ticket.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleReleaseAllReservedTickets = async () => {
    if (reservedTickets.length === 0) return;
    setBusyId('release_all');
    setAdminFeedback(null);
    try {
      const batch = writeBatch(db);
      for (const ticket of reservedTickets) {
        batch.set(doc(db, 'tickets', ticket.id), {
          number: ticket.number,
          status: 'available',
          holder: '',
          reservationId: '',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setConfirmReleaseAll(false);
      setAdminFeedback(`Se liberaron ${reservedTickets.length} boletas reservadas sin pago.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'tickets');
    } finally {
      setBusyId(null);
    }
  };

  const handleManualTicketSave = async (e: FormEvent) => {
    e.preventDefault();
    if (manualNumber < 1 || manualNumber > TOTAL_TICKETS) return;
    setBusyId('manual');
    setAdminFeedback(null);
    const ticketId = formatTicketId(manualNumber);
    try {
      await setDoc(doc(db, 'tickets', ticketId), {
        number: manualNumber,
        status: manualStatus,
        holder:
          manualStatus === 'available'
            ? ''
            : manualHolder.trim().slice(0, VALIDATION_LIMITS.HOLDER_MAX) || 'Participante',
        reservationId: '',
        updatedAt: serverTimestamp(),
      });
      setAdminFeedback(`Boleta #${ticketId} actualizada a "${manualStatus}".`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `tickets/${ticketId}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setBusyId('settings');
    setAdminFeedback(null);
    try {
      await setDoc(doc(db, 'raffle', 'main'), {
        ...raffleState,
        nequiNumber: nequi.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
        daviplataNumber: daviplata.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
        whatsappNumber: whatsapp.trim().slice(0, VALIDATION_LIMITS.PHONE_MAX),
        paymentNote: paymentNote.trim().slice(0, VALIDATION_LIMITS.NOTE_MAX),
        updatedAt: serverTimestamp(),
      });
      setAdminFeedback('Datos de pago y configuración guardados.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'raffle/main');
    } finally {
      setBusyId(null);
    }
  };

  const triggerOfficialSpin = async (prize: 1 | 2) => {
    const pool =
      prize === 2 && raffleState.firstWinnerNumber > 0
        ? eligibleTickets.filter((t) => t.number !== raffleState.firstWinnerNumber)
        : eligibleTickets;

    if (pool.length === 0) {
      setAdminFeedback('No hay boletas elegibles para girar la ruleta oficial.');
      return;
    }

    const winner = pool[secureRandomIndex(pool.length)];
    const spinId = `spin_${prize}_${Date.now()}`;
    const durationMs = 7000;
    const startedAtMs = Date.now();

    setBusyId(`spin_${prize}`);
    setAdminFeedback(`Girando ruleta en vivo para el ${prize === 1 ? '1er' : '2do'} premio...`);

    try {
      await setDoc(doc(db, 'raffle', 'main'), {
        ...raffleState,
        status: prize === 1 ? 'spinning_first' : 'spinning_second',
        rouletteTargetPrize: prize,
        rouletteActiveSpinId: spinId,
        rouletteWinningNumber: winner.number,
        rouletteStartedAtMs: startedAtMs,
        rouletteDurationMs: durationMs,
        updatedAt: serverTimestamp(),
      });

      setTimeout(async () => {
        try {
          await setDoc(doc(db, 'raffle', 'main'), {
            ...raffleState,
            status: prize === 1 ? 'first_won' : 'completed',
            rouletteTargetPrize: prize,
            rouletteActiveSpinId: spinId,
            rouletteWinningNumber: winner.number,
            rouletteStartedAtMs: startedAtMs,
            rouletteDurationMs: durationMs,
            firstWinnerNumber: prize === 1 ? winner.number : raffleState.firstWinnerNumber,
            firstWinnerHolder:
              prize === 1
                ? winner.holder || `Boleta #${formatTicketId(winner.number)}`
                : raffleState.firstWinnerHolder,
            secondWinnerNumber: prize === 2 ? winner.number : raffleState.secondWinnerNumber,
            secondWinnerHolder:
              prize === 2
                ? winner.holder || `Boleta #${formatTicketId(winner.number)}`
                : raffleState.secondWinnerHolder,
            updatedAt: serverTimestamp(),
          });
          setAdminFeedback(
            `Ganador ${prize === 1 ? '1er Premio' : '2do Premio'}: #${formatTicketId(winner.number)} (${winner.holder || 'Sin alias'})`
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'raffle/main');
        }
      }, durationMs + 250);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'raffle/main');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetDraw = async () => {
    setBusyId('reset');
    try {
      await setDoc(doc(db, 'raffle', 'main'), {
        ...raffleState,
        status: 'open',
        rouletteTargetPrize: 1,
        rouletteActiveSpinId: '',
        rouletteWinningNumber: 0,
        rouletteStartedAtMs: 0,
        firstWinnerNumber: 0,
        firstWinnerHolder: '',
        secondWinnerNumber: 0,
        secondWinnerHolder: '',
        updatedAt: serverTimestamp(),
      });
      setAdminFeedback('Resultados del sorteo reiniciados.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'raffle/main');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section id="admin" className="py-12 border-t border-[#232e4d] bg-[#0b0f1c]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="pixel-panel-elevated p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#2c3a5e] pb-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <h2 className="font-pixel text-lg text-slate-100">
                Panel del Organizador
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['reservations', `Reservas (${reservations.filter((r) => r.status === 'pending').length} pend.)`],
                  ['tickets', 'Editar Boleta'],
                  ['roulette', 'Ruleta Oficial y Pagos'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`px-3 py-1.5 text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                    tab === key
                      ? 'bg-emerald-500 text-[#0f1424] border-[#070a12]'
                      : 'bg-[#11172a] text-slate-300 border-[#2d3b61] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {adminFeedback && (
            <div className="bg-[#11172a] border border-amber-400 text-amber-200 px-4 py-2.5 text-xs">
              {adminFeedback}
            </div>
          )}

          {tab === 'reservations' && (
            <div className="space-y-3">
              {reservations.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">
                  Aún no hay reservas registradas en línea.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {reservations.map((res) => (
                    <div
                      key={res.id}
                      className="bg-[#11172a] border border-[#2c3a5e] p-4 space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-sm text-slate-100">
                            {res.buyerName}
                          </p>
                          <p className="text-slate-400 font-data">
                            WhatsApp: {res.whatsapp} · {res.buyerEmail}
                          </p>
                        </div>
                        <span
                          className={`font-semibold ${
                            res.status === 'confirmed'
                              ? 'text-emerald-400'
                              : res.status === 'cancelled'
                                ? 'text-slate-500'
                                : 'text-amber-400'
                          }`}
                        >
                          {res.status === 'confirmed'
                            ? 'Confirmado'
                            : res.status === 'cancelled'
                              ? 'Cancelado'
                              : 'Pendiente'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-slate-300 border-t border-[#222d4a] pt-2">
                        <span className="font-data font-bold text-amber-400">
                          {res.ticketNumbers.map((n) => `#${formatTicketId(n)}`).join(', ')}
                        </span>
                        <span className="font-data">
                          {formatCop(res.totalCop)} ({res.paymentMethod})
                        </span>
                      </div>

                      {res.notes && (
                        <p className="text-slate-400 italic">"{res.notes}"</p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {res.hasReceipt && (
                          <button
                            type="button"
                            disabled={loadingReceiptId === res.id}
                            onClick={() => handleViewReceipt(res)}
                            className="pixel-btn inline-flex items-center gap-1 bg-[#253256] hover:bg-[#31416f] text-sky-300 font-semibold px-3 py-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {loadingReceiptId === res.id ? 'Cargando...' : 'Ver captura'}
                          </button>
                        )}
                        {res.hasReceipt && (
                          <button
                            type="button"
                            disabled={busyId === `del_receipt_${res.id}`}
                            onClick={() => handleDeleteReceiptOnly(res)}
                            className="pixel-btn inline-flex items-center gap-1 bg-[#253256] hover:bg-rose-950 text-rose-300 font-semibold px-3 py-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Eliminar captura
                          </button>
                        )}
                        {res.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyId === res.id}
                            onClick={() => handleConfirmReservation(res)}
                            className="pixel-btn inline-flex items-center gap-1 bg-emerald-500 text-[#0f1424] font-semibold px-3 py-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Confirmar Pago
                          </button>
                        )}
                        {res.status === 'confirmed' && (
                          <button
                            type="button"
                            disabled={busyId === `revert_res_${res.id}`}
                            onClick={() => handleRevertReservationToPending(res)}
                            className="pixel-btn inline-flex items-center gap-1 bg-amber-500 hover:bg-amber-400 text-[#0f1424] font-semibold px-3 py-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {busyId === `revert_res_${res.id}`
                              ? 'Revirtiendo...'
                              : 'Revertir a pendiente'}
                          </button>
                        )}
                        {res.status !== 'confirmed' && (
                          <button
                            type="button"
                            disabled={busyId === res.id}
                            onClick={() => handleDeleteReservationAndRelease(res)}
                            className="pixel-btn inline-flex items-center gap-1 bg-rose-900 hover:bg-rose-800 text-rose-100 font-semibold px-3 py-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Eliminar sin pago y liberar
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {viewingReceipt && (
                <div
                  role="dialog"
                  aria-modal="true"
                  className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
                >
                  <div className="pixel-panel-elevated max-w-lg w-full p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-[#2c3a5e] pb-3">
                      <div>
                        <h3 className="font-pixel text-sm text-slate-100">
                          Comprobante de {viewingReceipt.res.buyerName}
                        </h3>
                        <p className="text-xs font-data text-amber-400 mt-0.5">
                          {viewingReceipt.res.ticketNumbers
                            .map((n) => `#${formatTicketId(n)}`)
                            .join(', ')}{' '}
                          · {formatCop(viewingReceipt.res.totalCop)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewingReceipt(null)}
                        aria-label="Cerrar comprobante"
                        className="text-slate-400 hover:text-white p-1 cursor-pointer"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="bg-[#0b0f1c] border border-[#2c3a5e] p-2 max-h-[65vh] overflow-auto flex justify-center">
                      <img
                        src={viewingReceipt.receipt.imageDataUrl}
                        alt={`Captura de pago de ${viewingReceipt.res.buyerName}`}
                        className="max-w-full h-auto object-contain"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        disabled={busyId === `del_receipt_${viewingReceipt.res.id}`}
                        onClick={() => handleDeleteReceiptOnly(viewingReceipt.res)}
                        className="pixel-btn inline-flex items-center gap-1.5 bg-rose-900 hover:bg-rose-800 text-rose-100 font-semibold text-xs px-3 py-2 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Eliminar captura
                      </button>

                      <div className="flex items-center gap-2">
                        {viewingReceipt.res.status === 'pending' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const target = viewingReceipt.res;
                              setViewingReceipt(null);
                              await handleConfirmReservation(target);
                            }}
                            className="pixel-btn inline-flex items-center gap-1.5 bg-emerald-500 text-[#0f1424] font-bold text-xs px-4 py-2 cursor-pointer"
                          >
                            <Check className="w-4 h-4" />
                            Confirmar Pago
                          </button>
                        )}
                        {viewingReceipt.res.status === 'confirmed' && (
                          <button
                            type="button"
                            disabled={busyId === `revert_res_${viewingReceipt.res.id}`}
                            onClick={() => handleRevertReservationToPending(viewingReceipt.res)}
                            className="pixel-btn inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-[#0f1424] font-bold text-xs px-3 py-2 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Revertir a pendiente
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setViewingReceipt(null)}
                          className="pixel-btn bg-[#253256] text-slate-100 font-semibold text-xs px-4 py-2 cursor-pointer"
                        >
                          Cerrar
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'tickets' && (
            <div className="space-y-6">
              <form
                onSubmit={handleManualTicketSave}
                className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end"
              >
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Número (1 - 120)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={manualNumber}
                    onChange={(e) => setManualNumber(Number(e.target.value))}
                    className="w-full bg-[#0b0f1c] border-2 border-[#324066] px-3 py-2 text-sm font-data text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Estado
                  </label>
                  <select
                    value={manualStatus}
                    onChange={(e) => setManualStatus(e.target.value as TicketStatus)}
                    className="w-full bg-[#0b0f1c] border-2 border-[#324066] px-3 py-2 text-sm text-slate-100"
                  >
                    <option value="available">Disponible (Libre)</option>
                    <option value="reserved">Reservado</option>
                    <option value="paid">Pagado</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Nombre en tablero
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.HOLDER_MAX}
                    value={manualHolder}
                    onChange={(e) => setManualHolder(e.target.value)}
                    placeholder="Ej. Juan P."
                    className="w-full bg-[#0b0f1c] border-2 border-[#324066] px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyId === 'manual'}
                  className="pixel-btn inline-flex items-center justify-center gap-2 bg-amber-500 text-[#0f1424] font-bold text-sm px-4 py-2.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Guardar Boleta
                </button>
              </form>

              <div className="border-t border-[#2c3a5e] pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-pixel text-sm text-amber-400">
                      Boletas reservadas sin pago ({reservedTickets.length})
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Libera al instante números que apartaron pero no realizaron el pago.
                    </p>
                  </div>

                  {reservedTickets.length > 0 && (
                    <div className="flex items-center gap-2">
                      {!confirmReleaseAll ? (
                        <button
                          type="button"
                          onClick={() => setConfirmReleaseAll(true)}
                          className="pixel-btn inline-flex items-center gap-1.5 bg-rose-900 hover:bg-rose-800 text-rose-100 font-semibold text-xs px-3 py-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Liberar todas las reservadas
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busyId === 'release_all'}
                            onClick={handleReleaseAllReservedTickets}
                            className="pixel-btn bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs px-3 py-2 cursor-pointer"
                          >
                            {busyId === 'release_all' ? 'Liberando...' : 'Sí, liberar todas'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmReleaseAll(false)}
                            className="text-xs text-slate-400 hover:text-white px-2 py-2 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {reservedTickets.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No hay boletas en estado reservado en este momento.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {reservedTickets.map((ticket) => (
                      <div
                        key={ticket.id}
                        className="bg-[#11172a] border border-[#2c3a5e] px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-data font-bold text-amber-400">
                            #{ticket.id}
                          </span>{' '}
                          <span className="text-slate-200 truncate">
                            {ticket.holder || 'Sin nombre'}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === `release_${ticket.id}`}
                          onClick={() => handleReleaseSingleTicket(ticket)}
                          className="text-rose-400 hover:text-rose-300 font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Liberar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Paid Tickets Revert List */}
              <div className="border-t border-[#2c3a5e] pt-5 space-y-3">
                <div>
                  <h3 className="font-pixel text-sm text-emerald-400">
                    Boletas marcadas como pagadas ({paidTickets.length})
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Si confirmaste un número por error o aún no te transfieren, reviértelo a reservada o libéralo al tablero.
                  </p>
                </div>

                {paidTickets.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No hay boletas marcadas como pagadas todavía.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {paidTickets.map((ticket) => (
                      <div
                        key={ticket.id}
                        className="bg-[#11172a] border border-emerald-500/40 px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-data font-bold text-emerald-400">
                            #{ticket.id}
                          </span>{' '}
                          <span className="text-slate-200 truncate">
                            {ticket.holder || 'Sin nombre'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === `revert_ticket_${ticket.id}`}
                            onClick={() => handleRevertTicketToReserved(ticket)}
                            className="text-amber-400 hover:text-amber-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            title="Volver a reservada (pendiente por pago)"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Pendiente
                          </button>

                          {confirmReleasePaidId === ticket.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyId === `release_${ticket.id}`}
                                onClick={async () => {
                                  await handleReleaseSingleTicket(ticket);
                                  setConfirmReleasePaidId(null);
                                }}
                                className="text-rose-300 bg-rose-900 px-1.5 py-0.5 font-bold cursor-pointer"
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmReleasePaidId(null)}
                                className="text-slate-400 hover:text-white cursor-pointer"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmReleasePaidId(ticket.id)}
                              className="text-rose-400 hover:text-rose-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                              title="Liberar como disponible"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Liberar
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'roulette' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Official Live Roulette Controls */}
              <div className="bg-[#11172a] border border-[#2c3a5e] p-5 space-y-4">
                <h3 className="font-pixel text-sm text-amber-400">
                  Control de Ruleta Oficial en Vivo
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Al presionar un giro oficial, todos los participantes conectados verán girar la ruleta hacia el mismo número ganador en tiempo real.
                </p>

                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeReservedInDraw}
                    onChange={(e) => setIncludeReservedInDraw(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Incluir boletas reservadas (por defecto solo boletas pagadas: {paidTickets.length})
                </label>

                <div className="flex flex-col gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={busyId === 'spin_1' || raffleState.firstWinnerNumber > 0}
                    onClick={() => triggerOfficialSpin(1)}
                    className="pixel-btn inline-flex items-center justify-center gap-2 bg-amber-500 disabled:opacity-50 text-[#0f1424] font-bold text-xs px-4 py-3 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Girar 1er Premio ($250.000 COP + Redragon K552)
                  </button>

                  <button
                    type="button"
                    disabled={
                      busyId === 'spin_2' ||
                      raffleState.firstWinnerNumber === 0 ||
                      raffleState.secondWinnerNumber > 0
                    }
                    onClick={() => triggerOfficialSpin(2)}
                    className="pixel-btn inline-flex items-center justify-center gap-2 bg-sky-400 disabled:opacity-50 text-[#0f1424] font-bold text-xs px-4 py-3 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Girar 2do Premio (PS3 Chipeada + Control)
                  </button>

                  {(raffleState.firstWinnerNumber > 0 || raffleState.secondWinnerNumber > 0) && (
                    <button
                      type="button"
                      disabled={busyId === 'reset'}
                      onClick={handleResetDraw}
                      className="inline-flex items-center justify-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 pt-2 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reiniciar resultados del sorteo
                    </button>
                  )}
                </div>
              </div>

              {/* Payment Config Form */}
              <form
                onSubmit={handleSaveSettings}
                className="bg-[#11172a] border border-[#2c3a5e] p-5 space-y-3"
              >
                <div className="flex items-center gap-2 text-slate-100 mb-1">
                  <Settings className="w-4 h-4 text-sky-400" />
                  <h3 className="font-pixel text-sm">Datos de Transferencia</h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Nequi</label>
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.PHONE_MAX}
                      value={nequi}
                      onChange={(e) => setNequi(e.target.value)}
                      className="w-full bg-[#0b0f1c] border border-[#324066] px-2.5 py-2 text-xs text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Daviplata</label>
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.PHONE_MAX}
                      value={daviplata}
                      onChange={(e) => setDaviplata(e.target.value)}
                      className="w-full bg-[#0b0f1c] border border-[#324066] px-2.5 py-2 text-xs text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">WhatsApp (ej. 57300...)</label>
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.PHONE_MAX}
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      className="w-full bg-[#0b0f1c] border border-[#324066] px-2.5 py-2 text-xs text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Nota de pago</label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.NOTE_MAX}
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    className="w-full bg-[#0b0f1c] border border-[#324066] px-2.5 py-2 text-xs text-slate-100"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busyId === 'settings'}
                  className="pixel-btn inline-flex items-center gap-2 bg-[#253256] hover:bg-[#31416f] text-slate-100 font-semibold text-xs px-4 py-2.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-amber-400" />
                  Guardar configuración
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
