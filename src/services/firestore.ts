import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { INITIAL_EVENTS } from '../data/events';
import {
  auth,
  db,
  handleFirestoreError,
  isFirebaseConfigured,
  OperationType,
} from '../firebase';
import type {
  AgendaSlot,
  CampusEvent,
  EventCategory,
  EventStatus,
  PosterTheme,
  RegistrationRecord,
  RegistrationStatus,
} from '../types';

function ensureDb() {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase Firestore is not configured yet.');
  }
  return db;
}

function sanitizeAgenda(agenda: AgendaSlot[]): AgendaSlot[] {
  return agenda
    .slice(0, 12)
    .filter((a) => a.time.trim() && a.label.trim())
    .map((a) => ({
      time: a.time.trim().slice(0, 24),
      label: a.label.trim().slice(0, 160),
    }));
}

function formatFirestoreTimestamp(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  if (typeof val === 'string') return val;
  return new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function mapEventDoc(id: string, data: DocumentData): CampusEvent {
  return {
    id,
    title: String(data.title ?? ''),
    collegeId: String(data.collegeId ?? 'loyola'),
    collegeName: String(data.collegeName ?? ''),
    category: (['Creative', 'Learning', 'Social'].includes(data.category)
      ? data.category
      : 'Learning') as EventCategory,
    dateLabel: String(data.dateLabel ?? ''),
    timeLabel: String(data.timeLabel ?? ''),
    isoDate: String(data.isoDate ?? ''),
    venue: String(data.venue ?? ''),
    feeInr: Number.isFinite(Number(data.feeInr)) ? Math.round(Number(data.feeInr)) : 0,
    seatsLeft: Number.isFinite(Number(data.seatsLeft)) ? Math.round(Number(data.seatsLeft)) : 0,
    capacity: Number.isFinite(Number(data.capacity)) ? Math.round(Number(data.capacity)) : 50,
    club: String(data.club ?? ''),
    summary: String(data.summary ?? ''),
    description: String(data.description ?? ''),
    requirements: String(data.requirements ?? ''),
    agenda: Array.isArray(data.agenda)
      ? data.agenda.map((slot: DocumentData) => ({
          time: String(slot?.time ?? ''),
          label: String(slot?.label ?? ''),
        }))
      : [],
    baseLikes: Number.isFinite(Number(data.baseLikes)) ? Math.round(Number(data.baseLikes)) : 0,
    imageUrl: typeof data.imageUrl === 'string' && data.imageUrl ? data.imageUrl : undefined,
    cropLeft: typeof data.cropLeft === 'boolean' ? data.cropLeft : undefined,
    posterTheme:
      typeof data.posterTheme === 'string'
        ? (data.posterTheme as PosterTheme)
        : undefined,
    status: data.status === 'draft' ? 'draft' : 'published',
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
  };
}

function mapRegistrationDoc(id: string, data: DocumentData): RegistrationRecord {
  return {
    id,
    confirmationId: String(data.confirmationId ?? ''),
    userId: String(data.userId ?? ''),
    eventId: String(data.eventId ?? ''),
    eventTitle: String(data.eventTitle ?? ''),
    collegeHosted: String(data.collegeHosted ?? ''),
    dateLabel: String(data.dateLabel ?? ''),
    timeLabel: String(data.timeLabel ?? ''),
    venue: String(data.venue ?? ''),
    studentName: String(data.studentName ?? ''),
    studentEmail: String(data.studentEmail ?? ''),
    studentCollege: String(data.studentCollege ?? ''),
    feeInr: Number.isFinite(Number(data.feeInr)) ? Math.round(Number(data.feeInr)) : 0,
    paymentMethod: (['UPI', 'Card', 'Net Banking', 'None'].includes(data.paymentMethod)
      ? data.paymentMethod
      : 'None') as RegistrationRecord['paymentMethod'],
    paymentStatus: String(data.paymentStatus ?? 'Free (Simulated)') as RegistrationStatus,
    attachmentName:
      typeof data.attachmentName === 'string' ? data.attachmentName : undefined,
    attachmentSize:
      typeof data.attachmentSize === 'string' ? data.attachmentSize : undefined,
    createdAt: formatFirestoreTimestamp(data.createdAt),
  };
}

/** Public / student read: only published events are permitted by firestore.rules. */
export async function fetchPublishedEvents(): Promise<CampusEvent[]> {
  const firestore = ensureDb();
  const path = 'events';
  try {
    const q = query(
      collection(firestore, path),
      where('status', '==', 'published'),
      orderBy('isoDate', 'asc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapEventDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/** Admin-only read: returns both published and draft events. */
export async function fetchAllEventsForAdmin(): Promise<CampusEvent[]> {
  const firestore = ensureDb();
  const path = 'events';
  try {
    const q = query(collection(firestore, path), orderBy('isoDate', 'asc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapEventDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface EventMutationInput {
  title: string;
  collegeId: string;
  collegeName: string;
  category: EventCategory;
  dateLabel: string;
  timeLabel: string;
  isoDate: string;
  venue: string;
  feeInr: number;
  seatsLeft: number;
  capacity: number;
  club: string;
  summary: string;
  description: string;
  requirements: string;
  agenda: AgendaSlot[];
  baseLikes?: number;
  imageUrl?: string;
  cropLeft?: boolean;
  posterTheme?: PosterTheme;
  status: EventStatus;
}

function validateSafeImageUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith('https://') ||
    /^\.\/src\/assets\/images\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(trimmed)
  ) {
    return trimmed.slice(0, 500);
  }
  return undefined;
}

export async function createEventDoc(
  eventId: string,
  input: EventMutationInput
): Promise<void> {
  const firestore = ensureDb();
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Sign in as an admin to create events.');

  const safeImageUrl = validateSafeImageUrl(input.imageUrl);
  const payload: Record<string, unknown> = {
    title: input.title.trim().slice(0, 120),
    collegeId: input.collegeId.trim().slice(0, 32),
    collegeName: input.collegeName.trim().slice(0, 120),
    category: input.category,
    dateLabel: input.dateLabel.trim().slice(0, 40),
    timeLabel: input.timeLabel.trim().slice(0, 40),
    isoDate: input.isoDate.trim(),
    venue: input.venue.trim().slice(0, 140),
    feeInr: Math.max(0, Math.min(50000, Math.round(input.feeInr))),
    capacity: Math.max(1, Math.min(10000, Math.round(input.capacity))),
    seatsLeft: Math.max(
      0,
      Math.min(Math.round(input.capacity), Math.round(input.seatsLeft))
    ),
    club: input.club.trim().slice(0, 100),
    summary: input.summary.trim().slice(0, 280),
    description: input.description.trim().slice(0, 2000),
    requirements: input.requirements.trim().slice(0, 400),
    agenda: sanitizeAgenda(input.agenda),
    baseLikes: Math.max(0, Math.round(input.baseLikes ?? 0)),
    status: input.status,
    posterTheme: input.posterTheme ?? 'custom',
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (safeImageUrl) payload.imageUrl = safeImageUrl;
  if (typeof input.cropLeft === 'boolean') payload.cropLeft = input.cropLeft;

  const path = `events/${eventId}`;
  try {
    await setDoc(doc(firestore, 'events', eventId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEventDoc(
  eventId: string,
  input: EventMutationInput
): Promise<void> {
  const firestore = ensureDb();
  const safeImageUrl = validateSafeImageUrl(input.imageUrl);

  const payload: Record<string, unknown> = {
    title: input.title.trim().slice(0, 120),
    collegeId: input.collegeId.trim().slice(0, 32),
    collegeName: input.collegeName.trim().slice(0, 120),
    category: input.category,
    dateLabel: input.dateLabel.trim().slice(0, 40),
    timeLabel: input.timeLabel.trim().slice(0, 40),
    isoDate: input.isoDate.trim(),
    venue: input.venue.trim().slice(0, 140),
    feeInr: Math.max(0, Math.min(50000, Math.round(input.feeInr))),
    capacity: Math.max(1, Math.min(10000, Math.round(input.capacity))),
    seatsLeft: Math.max(
      0,
      Math.min(Math.round(input.capacity), Math.round(input.seatsLeft))
    ),
    club: input.club.trim().slice(0, 100),
    summary: input.summary.trim().slice(0, 280),
    description: input.description.trim().slice(0, 2000),
    requirements: input.requirements.trim().slice(0, 400),
    agenda: sanitizeAgenda(input.agenda),
    baseLikes: Math.max(0, Math.round(input.baseLikes ?? 0)),
    status: input.status,
    posterTheme: input.posterTheme ?? 'custom',
    updatedAt: serverTimestamp(),
  };

  if (safeImageUrl) payload.imageUrl = safeImageUrl;
  if (typeof input.cropLeft === 'boolean') payload.cropLeft = input.cropLeft;

  const path = `events/${eventId}`;
  try {
    await updateDoc(doc(firestore, 'events', eventId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEventDoc(eventId: string): Promise<void> {
  const firestore = ensureDb();
  const path = `events/${eventId}`;
  try {
    await deleteDoc(doc(firestore, 'events', eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/** Explicit one-time admin action to seed the 10 curated Chennai sample events. */
export async function seedInitialEventsAsAdmin(): Promise<number> {
  const firestore = ensureDb();
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Sign in as an admin to seed events.');

  try {
    const batch = writeBatch(firestore);
    for (const ev of INITIAL_EVENTS) {
      const ref = doc(firestore, 'events', ev.id);
      const docData: Record<string, unknown> = {
        title: ev.title,
        collegeId: ev.collegeId,
        collegeName: ev.collegeName,
        category: ev.category,
        dateLabel: ev.dateLabel,
        timeLabel: ev.timeLabel,
        isoDate: ev.isoDate,
        venue: ev.venue,
        feeInr: ev.feeInr,
        seatsLeft: ev.seatsLeft,
        capacity: ev.capacity,
        club: ev.club,
        summary: ev.summary,
        description: ev.description,
        requirements: ev.requirements,
        agenda: sanitizeAgenda(ev.agenda),
        baseLikes: ev.baseLikes,
        status: 'published',
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (ev.imageUrl) docData.imageUrl = ev.imageUrl;
      if (ev.cropLeft) docData.cropLeft = ev.cropLeft;
      if (ev.posterTheme) docData.posterTheme = ev.posterTheme;
      batch.set(ref, docData);
    }
    await batch.commit();
    return INITIAL_EVENTS.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'events (batch seed)');
  }
}

export async function createRegistrationDoc(
  record: RegistrationRecord
): Promise<RegistrationRecord> {
  const firestore = ensureDb();
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Sign in with a student account to register.');

  const docId = record.confirmationId;
  const path = `registrations/${docId}`;
  const payload: Record<string, unknown> = {
    confirmationId: record.confirmationId,
    userId: uid,
    eventId: record.eventId,
    eventTitle: record.eventTitle.slice(0, 120),
    collegeHosted: record.collegeHosted.slice(0, 120),
    dateLabel: record.dateLabel.slice(0, 40),
    timeLabel: record.timeLabel.slice(0, 40),
    venue: record.venue.slice(0, 140),
    studentName: record.studentName.slice(0, 100),
    studentEmail: record.studentEmail.slice(0, 160),
    studentCollege: record.studentCollege.slice(0, 140),
    feeInr: Math.max(0, Math.min(50000, Math.round(record.feeInr))),
    paymentMethod: record.paymentMethod,
    paymentStatus: record.feeInr > 0 ? 'Paid (Simulated)' : 'Free (Simulated)',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (record.attachmentName) payload.attachmentName = record.attachmentName.slice(0, 160);
  if (record.attachmentSize) payload.attachmentSize = record.attachmentSize.slice(0, 40);

  try {
    await setDoc(doc(firestore, 'registrations', docId), payload);
    return { ...record, id: docId, userId: uid };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchMyRegistrations(uid: string): Promise<RegistrationRecord[]> {
  const firestore = ensureDb();
  const path = 'registrations';
  try {
    const q = query(
      collection(firestore, path),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapRegistrationDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllRegistrationsForAdmin(): Promise<RegistrationRecord[]> {
  const firestore = ensureDb();
  const path = 'registrations';
  try {
    const q = query(collection(firestore, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapRegistrationDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateRegistrationStatusAsAdmin(
  regId: string,
  nextStatus: RegistrationStatus
): Promise<void> {
  const firestore = ensureDb();
  const path = `registrations/${regId}`;
  try {
    await updateDoc(doc(firestore, 'registrations', regId), {
      paymentStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRegistrationAsAdmin(regId: string): Promise<void> {
  const firestore = ensureDb();
  const path = `registrations/${regId}`;
  try {
    await deleteDoc(doc(firestore, 'registrations', regId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
