import type { Timestamp } from 'firebase/firestore';

export const TOTAL_TICKETS = 120;
export const TICKET_PRICE_COP = 20000;
export const RAFFLE_GOAL_COP = TOTAL_TICKETS * TICKET_PRICE_COP; // 2,400,000 COP
export const ADMIN_EMAIL = 'gmurcia@unal.edu.co';

export const VALIDATION_LIMITS = {
  TITLE_MAX: 100,
  SUBTITLE_MAX: 240,
  PHONE_MAX: 30,
  NOTE_MAX: 240,
  HOLDER_MAX: 40,
  BUYER_NAME_MAX: 60,
  EMAIL_MAX: 120,
  MAX_TICKETS_PER_RESERVATION: 10,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
} as const;

export type RaffleStatus =
  | 'open'
  | 'sold_out'
  | 'spinning_first'
  | 'first_won'
  | 'spinning_second'
  | 'completed';

export type TicketStatus = 'available' | 'reserved' | 'paid';

export type PaymentMethod = 'Nequi' | 'Daviplata' | 'Bancolombia' | 'Efectivo';

export type ReservationStatus = 'pending' | 'confirmed' | 'cancelled';

export interface RaffleState {
  title: string;
  subtitle: string;
  goalCop: number;
  ticketPriceCop: number;
  totalTickets: number;
  status: RaffleStatus;
  nequiNumber: string;
  daviplataNumber: string;
  whatsappNumber: string;
  paymentNote: string;
  rouletteTargetPrize: 1 | 2;
  rouletteActiveSpinId: string;
  rouletteWinningNumber: number;
  rouletteStartedAtMs: number;
  rouletteDurationMs: number;
  firstWinnerNumber: number;
  firstWinnerHolder: string;
  secondWinnerNumber: number;
  secondWinnerHolder: string;
  updatedAt?: Timestamp | null;
}

export interface RaffleTicket {
  id: string; // "001" .. "120"
  number: number; // 1 .. 120
  status: TicketStatus;
  holder: string;
  reservationId: string;
  updatedAt?: Timestamp | null;
}

export interface Reservation {
  id: string;
  buyerUid: string;
  buyerName: string;
  buyerEmail: string;
  whatsapp: string;
  ticketNumbers: number[];
  totalCop: number;
  paymentMethod: PaymentMethod;
  status: ReservationStatus;
  notes: string;
  hasReceipt?: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PaymentReceipt {
  reservationId: string;
  imageDataUrl: string;
  fileName: string;
  createdAt?: Timestamp | null;
}

export const DEFAULT_RAFFLE_STATE: RaffleState = {
  title: 'Rifa Solidaria · Portátil Arquitectura',
  subtitle:
    'Rifa pro fondos para recuperar el computador portátil de estudio tras el robo del 14 de diciembre. 120 números a $20.000 COP y ruleta en vivo al venderlos todos.',
  goalCop: RAFFLE_GOAL_COP,
  ticketPriceCop: TICKET_PRICE_COP,
  totalTickets: TOTAL_TICKETS,
  status: 'open',
  nequiNumber: 'Por confirmar con el organizador',
  daviplataNumber: 'Por confirmar con el organizador',
  whatsappNumber: '',
  paymentNote:
    'Envía el comprobante con tus números elegidos para confirmar tu boleta en el tablero.',
  rouletteTargetPrize: 1,
  rouletteActiveSpinId: '',
  rouletteWinningNumber: 0,
  rouletteStartedAtMs: 0,
  rouletteDurationMs: 7000,
  firstWinnerNumber: 0,
  firstWinnerHolder: '',
  secondWinnerNumber: 0,
  secondWinnerHolder: '',
};

export function formatTicketId(num: number): string {
  return String(num).padStart(3, '0');
}

export function formatCop(amount: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);
}
