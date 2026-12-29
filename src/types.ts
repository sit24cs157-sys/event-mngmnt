export type EventCategory = 'Creative' | 'Learning' | 'Social';

export type PaymentMethod = 'UPI' | 'Card' | 'Net Banking';

export type PosterTheme = 'wcc' | 'stella' | 'ssn' | 'loyola-eco' | 'anna-tide' | 'custom';

export interface AgendaSlot {
  time: string;
  label: string;
}

export interface CollegeInfo {
  id: string;
  name: string;
  shortName: string;
  area: string;
  founded: string;
  code: string;
}

export interface CampusEvent {
  id: string;
  title: string;
  collegeId: string;
  collegeName: string;
  category: EventCategory;
  dateLabel: string;
  timeLabel: string;
  isoDate: string;
  venue: string;
  feeInr: number; // 0 means Free
  seatsLeft: number;
  capacity: number;
  club: string;
  summary: string;
  description: string;
  agenda: AgendaSlot[];
  requirements: string;
  baseLikes: number;
  imageUrl?: string;
  cropLeft?: boolean;
  posterTheme?: PosterTheme;
  attachmentName?: string;
  attachmentSize?: string;
  attachmentDataUrl?: string;
  isUserSubmitted?: boolean;
}

export interface UploadedFileMeta {
  name: string;
  sizeBytes: number;
  sizeLabel: string;
  type: string;
  isImage: boolean;
  dataUrl: string;
}

export interface RegistrationRecord {
  confirmationId: string;
  eventId: string;
  eventTitle: string;
  collegeHosted: string;
  dateLabel: string;
  timeLabel: string;
  venue: string;
  studentName: string;
  studentEmail: string;
  studentCollege: string;
  feeInr: number;
  paymentMethod?: PaymentMethod;
  paymentStatus: 'Free (Simulated)' | 'Paid (Simulated)';
  createdAt: string;
  attachmentName?: string;
  attachmentSize?: string;
  attachmentIsImage?: boolean;
  attachmentDataUrl?: string;
}

export interface AppState {
  likedIds: string[];
  savedIds: string[];
  registrations: RegistrationRecord[];
  customEvents: CampusEvent[];
}
