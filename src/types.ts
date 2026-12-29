export type EventCategory = 'Creative' | 'Learning' | 'Social';

export type PaymentMethod = 'UPI' | 'Card' | 'Net Banking';

export type EventStatus = 'published' | 'draft';

export type RegistrationStatus =
  | 'Free (Simulated)'
  | 'Paid (Simulated)'
  | 'Confirmed by Admin'
  | 'Cancelled';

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
  status?: EventStatus;
  createdBy?: string;
  isSamplePreview?: boolean;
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
  id?: string;
  confirmationId: string;
  userId?: string;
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
  paymentMethod: PaymentMethod | 'None';
  paymentStatus: RegistrationStatus;
  createdAt: string;
  attachmentName?: string;
  attachmentSize?: string;
  attachmentIsImage?: boolean;
  attachmentDataUrl?: string; // local preview only; never stored in Firestore
}

export interface AuthSession {
  uid: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  roleClaim: string | null;
}

/** Browser-only UI preferences (never roles, auth tokens, or admin data) */
export interface UiPreferences {
  likedIds: string[];
  savedIds: string[];
}
