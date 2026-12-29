import { CHENNAI_COLLEGES, INITIAL_EVENTS, formatInr } from './data/events';
import { isFirebaseConfigured, missingFirebaseEnvKeys } from './firebase';
import { renderEditorialPosterSvg } from './posters';
import {
  adminSignIn,
  friendlyAuthError,
  invokeSetAdminRole,
  signOutAccount,
  studentSignIn,
  studentSignUp,
  subscribeAuthSession,
} from './services/auth';
import {
  createEventDoc,
  createRegistrationDoc,
  deleteEventDoc,
  deleteRegistrationAsAdmin,
  fetchAllEventsForAdmin,
  fetchAllRegistrationsForAdmin,
  fetchMyRegistrations,
  fetchPublishedEvents,
  seedInitialEventsAsAdmin,
  updateEventDoc,
  updateRegistrationStatusAsAdmin,
  type EventMutationInput,
} from './services/firestore';
import {
  generateUniqueConfirmationId,
  loadUiPreferences,
  saveUiPreferences,
} from './storage';
import type {
  AuthSession,
  CampusEvent,
  EventCategory,
  EventStatus,
  PaymentMethod,
  PosterTheme,
  RegistrationRecord,
  RegistrationStatus,
  UiPreferences,
  UploadedFileMeta,
} from './types';

type CategoryFilter = 'All' | EventCategory | 'Saved';
type PriceFilter = 'all' | 'free' | 'paid';
type DrawerTab = 'saved' | 'passes';
type ModalMode =
  | 'detail'
  | 'register'
  | 'checkout'
  | 'confirmation'
  | 'auth'
  | 'setup'
  | 'admin-event-form';
type AuthTab = 'student-signin' | 'student-signup' | 'admin-signin';
type AdminTab = 'events' | 'registrations' | 'roles';

interface DraftRegistration {
  studentName: string;
  studentEmail: string;
  studentCollege: string;
  customCollege: string;
  paymentMethod: PaymentMethod;
  attachment: UploadedFileMeta | null;
}

const OTHER_COLLEGE_VALUE = '__other__';

const prefs: UiPreferences = loadUiPreferences();

let authReady = false;
let authSession: AuthSession | null = null;

let publishedEvents: CampusEvent[] = isFirebaseConfigured
  ? []
  : INITIAL_EVENTS.map((e) => ({ ...e, status: 'published', isSamplePreview: true }));
let eventsLoading = isFirebaseConfigured;
let eventsError: string | null = null;

let myRegistrations: RegistrationRecord[] = [];
let myRegsLoading = false;

let adminEvents: CampusEvent[] = [];
let adminRegistrations: RegistrationRecord[] = [];
let adminLoading = false;
let adminError: string | null = null;
let adminTab: AdminTab = 'events';
let editingEventId: string | null = null;

let categoryFilter: CategoryFilter = 'All';
let collegeFilter = 'all';
let priceFilter: PriceFilter = 'all';
let searchQuery = '';

let activeEventId: string | null = null;
let modalMode: ModalMode = 'detail';
let authTab: AuthTab = 'student-signin';
let authFormError = '';
let authSubmitting = false;
let latestConfirmation: RegistrationRecord | null = null;
let activeDrawerTab: DrawerTab = 'saved';
let toastTimer: number | undefined;
let draftReg: DraftRegistration = createEmptyDraft();

function createEmptyDraft(): DraftRegistration {
  return {
    studentName: authSession?.displayName ?? '',
    studentEmail: authSession?.email ?? '',
    studentCollege: CHENNAI_COLLEGES[0].name,
    customCollege: '',
    paymentMethod: 'UPI',
    attachment: null,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeImageSrc(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('https://') ||
    /^\.\/src\/assets\/images\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(trimmed)
  ) {
    return trimmed;
  }
  return undefined;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatIsoDateLabel(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function showToast(message: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-visible');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.classList.remove('is-visible');
  }, 2800);
}

function findEvent(id: string): CampusEvent | undefined {
  return publishedEvents.find((e) => e.id === id) ?? adminEvents.find((e) => e.id === id);
}

function renderEventMediaMarkup(event: CampusEvent, isDetail = false): string {
  const safeSrc = sanitizeImageSrc(event.imageUrl);
  if (safeSrc) {
    const cls = event.cropLeft ? 'crop-left' : '';
    const safeFallback = escapeHtml(`${event.collegeName} — ${event.title}`).replace(/'/g, '&#39;');
    return `
      <img
        src="${escapeHtml(safeSrc)}"
        alt="${escapeHtml(event.title)} hosted by ${escapeHtml(event.collegeName)}"
        class="${cls}"
        referrerpolicy="no-referrer"
        onerror="this.style.display='none';this.parentElement.setAttribute('data-fallback','1');this.parentElement.setAttribute('data-fallback-label','${safeFallback}');"
      >
    `;
  }
  const college = CHENNAI_COLLEGES.find((c) => c.id === event.collegeId);
  const kicker = `${college ? college.code : 'CHN'} · ${event.category.toUpperCase()}`;
  return renderEditorialPosterSvg(
    event.posterTheme ?? (isDetail ? 'anna-tide' : 'custom'),
    kicker,
    event.title
  );
}

function heartIcon(filled: boolean): string {
  return filled
    ? `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 20.6s-7.4-4.7-9.6-9.1C.8 8.3 2.5 4.5 6.4 4.5c2 0 3.7 1.1 4.6 2.7l1 1.6 1-1.6c.9-1.6 2.6-2.7 4.6-2.7 3.9 0 5.6 3.8 4 7-2.2 4.4-9.6 9.1-9.6 9.1z"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.6s-7.4-4.7-9.6-9.1C.8 8.3 2.5 4.5 6.4 4.5c2 0 3.7 1.1 4.6 2.7l1 1.6 1-1.6c.9-1.6 2.6-2.7 4.6-2.7 3.9 0 5.6 3.8 4 7-2.2 4.4-9.6 9.1-9.6 9.1z"/></svg>`;
}

function bookmarkIcon(filled: boolean): string {
  return filled
    ? `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 3h12v18l-6-4.2L6 21V3z"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.2L6 21V3z"/></svg>`;
}

function docIcon(): string {
  return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`;
}

function renderSetupChecklistMarkup(): string {
  const keysList = missingFirebaseEnvKeys
    .map((k) => `<span class="mono">${escapeHtml(k)}</span>`)
    .join(', ');
  return `
    <div class="notice notice-warm">
      <strong>Firebase is not configured yet.</strong> Authentication, Firestore event storage, student registration records, and the Admin Dashboard stay inactive until <span class="mono">VITE_FIREBASE_*</span> environment variables are set.
    </div>
    <div class="setup-checklist">
      <div><strong>Missing environment variables:</strong> ${keysList}</div>
      <div><strong>1. Configure web client:</strong> Copy <span class="mono">.env.example</span> to <span class="mono">.env.local</span> and paste your Firebase Web App config (public keys only — never service account keys).</div>
      <div><strong>2. Enable Auth &amp; Firestore:</strong> Enable Email/Password authentication and create a Firestore database in Firebase Console.</div>
      <div><strong>3. Deploy rules &amp; Cloud Function:</strong> Deploy <span class="mono">firestore.rules</span>, <span class="mono">firestore.indexes.json</span>, and <span class="mono">functions/src/index.ts</span> (<span class="mono">setAdminRole</span>).</div>
      <div><strong>4. Grant first admin custom claim:</strong> Run the documented Admin SDK script using Application Default Credentials (see <span class="mono">FIREBASE_SETUP.md</span>).</div>
    </div>
    <div class="setup-code-box">firebase deploy --only firestore:rules,firestore:indexes,functions
gcloud auth application-default login
export GOOGLE_CLOUD_PROJECT="your-firebase-project-id"
node functions/scripts/grant-first-admin.mjs admin@yourcollege.edu.in</div>
  `;
}

/* ==========================================================================
   Data Syncing (Firestore when configured)
   ========================================================================== */
async function refreshPublishedEvents(): Promise<void> {
  if (!isFirebaseConfigured) {
    publishedEvents = INITIAL_EVENTS.map((e) => ({
      ...e,
      status: 'published',
      isSamplePreview: true,
    }));
    eventsLoading = false;
    eventsError = null;
    updateStatsAndChrome();
    renderCollegesGrid();
    renderEventsGrid();
    return;
  }

  eventsLoading = true;
  eventsError = null;
  renderEventsGrid();

  try {
    publishedEvents = await fetchPublishedEvents();
    eventsError = null;
  } catch (err) {
    eventsError = err instanceof Error ? err.message : 'Unable to load published events from Firestore.';
  } finally {
    eventsLoading = false;
    updateStatsAndChrome();
    renderCollegesGrid();
    renderEventsGrid();
  }
}

async function refreshMyRegistrations(): Promise<void> {
  if (!isFirebaseConfigured || !authSession) {
    myRegistrations = [];
    myRegsLoading = false;
    updateStatsAndChrome();
    if (!isDrawerHidden()) renderDrawerBody();
    return;
  }

  myRegsLoading = true;
  if (!isDrawerHidden()) renderDrawerBody();

  try {
    myRegistrations = await fetchMyRegistrations(authSession.uid);
  } catch (err) {
    showToast(err instanceof Error ? 'Could not load your registrations.' : 'Firestore read failed.');
  } finally {
    myRegsLoading = false;
    updateStatsAndChrome();
    if (!isDrawerHidden()) renderDrawerBody();
  }
}

async function refreshAdminData(): Promise<void> {
  if (!isFirebaseConfigured || !authSession?.isAdmin) {
    adminEvents = [];
    adminRegistrations = [];
    adminLoading = false;
    adminError = null;
    renderAdminSection();
    return;
  }

  adminLoading = true;
  adminError = null;
  renderAdminSection();

  try {
    const [events, regs] = await Promise.all([
      fetchAllEventsForAdmin(),
      fetchAllRegistrationsForAdmin(),
    ]);
    adminEvents = events;
    adminRegistrations = regs;
  } catch (err) {
    adminError =
      err instanceof Error ? 'Failed to load admin records. Confirm your role=admin claim and Firestore rules.' : 'Admin load failed.';
  } finally {
    adminLoading = false;
    renderAdminSection();
  }
}

/* ==========================================================================
   Chrome, Status Indicators & Summary Stats
   ========================================================================== */
function updateStatsAndChrome(): void {
  const setupBanner = document.getElementById('setupBanner');
  const heroStatusNote = document.getElementById('heroStatusNote');
  const footerStatus = document.getElementById('footerStatus');
  const headerAccountBtn = document.getElementById('headerAccountBtn');
  const heroAuthBtn = document.getElementById('heroAuthBtn');
  const mobileAccountBtn = document.getElementById('mobileAccountBtn');
  const eventsSubtitle = document.getElementById('eventsSubtitle');

  if (setupBanner) {
    setupBanner.hidden = isFirebaseConfigured;
  }

  if (heroStatusNote) {
    if (!isFirebaseConfigured) {
      heroStatusNote.textContent =
        'Setup required: Firebase environment variables are not configured yet. Browsing sample Chennai events only — authentication and registration are inactive.';
    } else if (authSession?.isAdmin) {
      heroStatusNote.textContent = `Signed in as admin (${authSession.email}) with verified role=admin claim.`;
    } else if (authSession) {
      heroStatusNote.textContent = `Signed in as student (${authSession.email}). Registrations save to your Firestore account.`;
    } else {
      heroStatusNote.textContent =
        'Firebase Auth and Firestore connected. Create a student account to register; admin sign-in requires the role=admin custom claim.';
    }
  }

  if (footerStatus) {
    footerStatus.textContent = !isFirebaseConfigured
      ? 'Firebase setup required · Auth inactive'
      : authSession
      ? `Connected · Signed in as ${authSession.isAdmin ? 'Admin' : 'Student'}`
      : 'Connected to Firebase Auth & Firestore';
  }

  if (headerAccountBtn) {
    if (!isFirebaseConfigured) {
      headerAccountBtn.textContent = 'Setup Required';
    } else if (authSession?.isAdmin) {
      headerAccountBtn.textContent = 'Admin Account';
    } else if (authSession) {
      headerAccountBtn.textContent = 'My Account';
    } else {
      headerAccountBtn.textContent = 'Sign In';
    }
  }

  if (mobileAccountBtn) {
    mobileAccountBtn.textContent = !isFirebaseConfigured
      ? 'Firebase Setup Required'
      : authSession
      ? `Account (${authSession.email})`
      : 'Sign In / Create Account';
  }

  if (heroAuthBtn) {
    if (!isFirebaseConfigured) {
      heroAuthBtn.textContent = 'View Firebase Setup';
    } else if (authSession) {
      heroAuthBtn.textContent = authSession.isAdmin ? 'Open Admin Dashboard' : 'View My Registrations';
    } else {
      heroAuthBtn.textContent = 'Student Sign In';
    }
  }

  if (eventsSubtitle) {
    eventsSubtitle.textContent = isFirebaseConfigured
      ? 'Live published events from Firestore. Filter by category, college, or entry fee, and sign in with a student account to register.'
      : 'Sample Chennai catalog preview while Firebase is unconfigured. Connect VITE_FIREBASE_* to load live Firestore events and enable accounts.';
  }

  const statEvents = document.getElementById('statEvents');
  const statSaved = document.getElementById('statSaved');
  const statPasses = document.getElementById('statPasses');
  const statPassesLabel = document.getElementById('statPassesLabel');

  if (statEvents) {
    statEvents.textContent = eventsLoading
      ? 'Loading…'
      : `${publishedEvents.length} ${publishedEvents.length === 1 ? 'Event' : 'Events'}`;
  }
  if (statSaved) {
    const savedCount = prefs.savedIds.filter((id) => Boolean(findEvent(id))).length;
    statSaved.textContent = `${savedCount} Saved`;
  }
  if (statPasses && statPassesLabel) {
    if (!isFirebaseConfigured) {
      statPasses.textContent = 'Setup req.';
      statPassesLabel.textContent = 'Connect Firebase for passes';
    } else if (!authSession) {
      statPasses.textContent = 'Sign in';
      statPassesLabel.textContent = 'To view your registrations';
    } else {
      statPasses.textContent = `${myRegistrations.length} ${myRegistrations.length === 1 ? 'Pass' : 'Passes'}`;
      statPassesLabel.textContent = 'Stored in Firestore';
    }
  }
}

function populateCollegeSelect(): void {
  const filterSelect = document.getElementById('collegeFilter') as HTMLSelectElement | null;
  if (!filterSelect) return;
  const current = filterSelect.value || 'all';
  filterSelect.innerHTML =
    `<option value="all">All colleges (8)</option>` +
    CHENNAI_COLLEGES.map(
      (c) => `<option value="${c.id}">${escapeHtml(c.shortName)}</option>`
    ).join('');
  filterSelect.value = current;
}

function getFilteredEvents(): CampusEvent[] {
  const q = searchQuery.trim().toLowerCase();
  return publishedEvents.filter((event) => {
    if (categoryFilter === 'Saved') {
      if (!prefs.savedIds.includes(event.id)) return false;
    } else if (categoryFilter !== 'All' && event.category !== categoryFilter) {
      return false;
    }
    if (collegeFilter !== 'all' && event.collegeId !== collegeFilter) {
      return false;
    }
    if (priceFilter === 'free' && event.feeInr > 0) return false;
    if (priceFilter === 'paid' && event.feeInr === 0) return false;

    if (q) {
      const hay = `${event.title} ${event.collegeName} ${event.venue} ${event.club} ${event.summary} ${event.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderEventsGrid(): void {
  const grid = document.getElementById('eventsGrid');
  const countEl = document.getElementById('resultsCount');
  const clearBtn = document.getElementById('clearFiltersBtn') as HTMLButtonElement | null;
  if (!grid || !countEl) return;

  if (eventsLoading) {
    countEl.textContent = 'Loading published events from Firestore…';
    if (clearBtn) clearBtn.hidden = true;
    grid.innerHTML = `<div class="loading-state">Loading Chennai campus events from Firestore…</div>`;
    return;
  }

  if (eventsError) {
    countEl.textContent = 'Could not load events';
    if (clearBtn) clearBtn.hidden = true;
    grid.innerHTML = `
      <div class="empty-state">
        <h3>Firestore read error</h3>
        <p>Check that your Firestore database exists and <span class="mono">firestore.rules</span> is deployed.</p>
        <button type="button" class="btn btn-secondary btn-sm" id="retryEventsBtn">Retry</button>
      </div>
    `;
    document.getElementById('retryEventsBtn')?.addEventListener('click', () => {
      void refreshPublishedEvents();
    });
    return;
  }

  const filtered = getFilteredEvents();
  const hasFilters =
    categoryFilter !== 'All' ||
    collegeFilter !== 'all' ||
    priceFilter !== 'all' ||
    searchQuery.trim() !== '';

  if (clearBtn) clearBtn.hidden = !hasFilters;

  countEl.textContent = `${isFirebaseConfigured ? 'Showing' : 'Sample preview ·'} ${filtered.length} ${filtered.length === 1 ? 'event' : 'events'}`;

  if (filtered.length === 0) {
    const msg =
      publishedEvents.length === 0 && isFirebaseConfigured
        ? 'No published events exist in Firestore yet. Sign in with an admin account to create events or seed the 10 Chennai sample events.'
        : categoryFilter === 'Saved'
        ? 'Save any event with the bookmark icon to keep it in this browser.'
        : 'Try switching categories, choosing all colleges, or clearing your search.';
    grid.innerHTML = `
      <div class="empty-state">
        <h3>${publishedEvents.length === 0 && isFirebaseConfigured ? 'No published events yet' : 'No matching events found'}</h3>
        <p>${escapeHtml(msg)}</p>
        ${
          hasFilters
            ? `<button type="button" class="btn btn-secondary btn-sm" id="emptyResetBtn">Show all events</button>`
            : `<button type="button" class="btn btn-primary btn-sm" id="emptyAdminBtn">Open Admin Section</button>`
        }
      </div>
    `;
    document.getElementById('emptyResetBtn')?.addEventListener('click', resetFilters);
    document.getElementById('emptyAdminBtn')?.addEventListener('click', () => {
      document.getElementById('admin')?.scrollIntoView({ behavior: 'smooth' });
    });
    return;
  }

  grid.innerHTML = filtered
    .map((event) => {
      const isLiked = prefs.likedIds.includes(event.id);
      const isSaved = prefs.savedIds.includes(event.id);
      const likeCount = event.baseLikes + (isLiked ? 1 : 0);
      const priceLabel = formatInr(event.feeInr);
      const priceClass = event.feeInr === 0 ? 'event-price is-free' : 'event-price';

      return `
        <article class="event-card" data-event-id="${escapeHtml(event.id)}">
          <div class="event-media" role="button" tabindex="0" data-action="detail" data-id="${escapeHtml(event.id)}" aria-label="View details for ${escapeHtml(event.title)}">
            ${renderEventMediaMarkup(event)}
          </div>

          <div class="event-body">
            <div class="event-meta-top">
              <div class="event-meta-inline">
                <span class="event-cat-text">${escapeHtml(event.category)}</span>
                <span aria-hidden="true">·</span>
                <span>${escapeHtml(event.dateLabel)}</span>
                ${event.isSamplePreview ? `<span aria-hidden="true">·</span><span>Sample</span>` : ''}
              </div>
              <span class="tabular">${event.seatsLeft} seats</span>
            </div>

            <button type="button" class="event-title" data-action="detail" data-id="${escapeHtml(event.id)}">
              ${escapeHtml(event.title)}
            </button>

            <div class="event-college">${escapeHtml(event.collegeName)}</div>
            <p class="event-desc">${escapeHtml(event.summary)}</p>

            <div class="event-schedule">
              <span>${escapeHtml(event.timeLabel)}</span>
              <span aria-hidden="true">·</span>
              <span>${escapeHtml(event.venue)}</span>
            </div>
          </div>

          <div class="event-footer">
            <span class="${priceClass} tabular">${escapeHtml(priceLabel)}</span>

            <div class="event-card-actions">
              <button
                type="button"
                class="icon-btn ${isLiked ? 'is-liked' : ''}"
                data-action="like"
                data-id="${escapeHtml(event.id)}"
                aria-pressed="${isLiked}"
                aria-label="${isLiked ? 'Unlike' : 'Like'} ${escapeHtml(event.title)}"
              >
                ${heartIcon(isLiked)}
                <span class="tabular">${likeCount}</span>
              </button>

              <button
                type="button"
                class="icon-btn ${isSaved ? 'is-saved' : ''}"
                data-action="save"
                data-id="${escapeHtml(event.id)}"
                aria-pressed="${isSaved}"
                aria-label="${isSaved ? 'Remove bookmark for' : 'Save'} ${escapeHtml(event.title)}"
              >
                ${bookmarkIcon(isSaved)}
              </button>

              <button
                type="button"
                class="btn btn-primary btn-sm"
                data-action="register"
                data-id="${escapeHtml(event.id)}"
              >
                ${event.feeInr === 0 ? 'Apply' : 'Register'}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderCollegesGrid(): void {
  const container = document.getElementById('collegesGrid');
  if (!container) return;

  container.innerHTML = CHENNAI_COLLEGES.map((college) => {
    const count = publishedEvents.filter((e) => e.collegeId === college.id).length;
    const isActive = collegeFilter === college.id;
    return `
      <button
        type="button"
        class="college-tile ${isActive ? 'is-active' : ''}"
        data-college-pick="${college.id}"
      >
        <span class="college-code">${escapeHtml(college.code)} · ${escapeHtml(college.founded)}</span>
        <span class="college-name">${escapeHtml(college.name)}</span>
        <span class="college-area">${escapeHtml(college.area)}</span>
        <span class="college-count tabular">${count} upcoming ${count === 1 ? 'event' : 'events'}</span>
      </button>
    `;
  }).join('');
}

function syncCategoryButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-category]').forEach((btn) => {
    const val = btn.dataset.category as CategoryFilter;
    btn.setAttribute('aria-pressed', String(val === categoryFilter));
  });
}

function resetFilters(): void {
  categoryFilter = 'All';
  collegeFilter = 'all';
  priceFilter = 'all';
  searchQuery = '';
  const searchEl = document.getElementById('searchInput') as HTMLInputElement | null;
  const collegeEl = document.getElementById('collegeFilter') as HTMLSelectElement | null;
  const priceEl = document.getElementById('priceFilter') as HTMLSelectElement | null;
  if (searchEl) searchEl.value = '';
  if (collegeEl) collegeEl.value = 'all';
  if (priceEl) priceEl.value = 'all';
  syncCategoryButtons();
  renderCollegesGrid();
  renderEventsGrid();
}

function toggleLike(eventId: string): void {
  const idx = prefs.likedIds.indexOf(eventId);
  if (idx >= 0) prefs.likedIds.splice(idx, 1);
  else prefs.likedIds.push(eventId);
  saveUiPreferences(prefs);
  renderEventsGrid();
  if (activeEventId === eventId && modalMode === 'detail' && !isModalHidden()) {
    renderModal();
  }
}

function toggleSave(eventId: string): void {
  const idx = prefs.savedIds.indexOf(eventId);
  const event = findEvent(eventId);
  if (idx >= 0) {
    prefs.savedIds.splice(idx, 1);
    showToast('Removed from Saved');
  } else {
    prefs.savedIds.push(eventId);
    showToast(event ? `Saved "${event.title}" in browser` : 'Saved in browser');
  }
  saveUiPreferences(prefs);
  updateStatsAndChrome();
  renderEventsGrid();
  if (!isDrawerHidden()) renderDrawerBody();
  if (activeEventId === eventId && modalMode === 'detail' && !isModalHidden()) {
    renderModal();
  }
}

/* ==========================================================================
   Role-Gated Admin Dashboard Section
   ========================================================================== */
function renderAdminSection(): void {
  const container = document.getElementById('adminSectionContent');
  if (!container) return;

  if (!isFirebaseConfigured) {
    container.innerHTML = `
      <div class="auth-gate-card">
        <h3 class="auth-gate-title">Firebase Setup Required</h3>
        <p style="font-size:0.92rem;color:var(--ink-muted);max-width:65ch;">
          The Admin Dashboard is locked until your Firebase project is connected via <span class="mono">VITE_FIREBASE_*</span> variables, <span class="mono">firestore.rules</span> is deployed, and the first admin receives the server-assigned <span class="mono">role=admin</span> custom claim.
        </p>
        ${renderSetupChecklistMarkup()}
      </div>
    `;
    return;
  }

  if (!authReady) {
    container.innerHTML = `<div class="loading-state">Verifying Firebase Authentication session…</div>`;
    return;
  }

  if (!authSession) {
    container.innerHTML = `
      <div class="auth-gate-card">
        <h3 class="auth-gate-title">Admin Sign In Required</h3>
        <p style="font-size:0.92rem;color:var(--ink-muted);max-width:62ch;">
          Admin accounts cannot be self-registered. Sign in with an existing Firebase account whose ID token carries the trusted <span class="mono">role=admin</span> custom claim set by the Firebase Admin SDK Cloud Function.
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:12px;">
          <button type="button" class="btn btn-primary" id="adminSectionSignInBtn">Admin Sign In</button>
          <button type="button" class="btn btn-secondary" id="adminSectionStudentBtn">Student Sign In / Create Account</button>
        </div>
      </div>
    `;
    document.getElementById('adminSectionSignInBtn')?.addEventListener('click', () => {
      openAuthModal('admin-signin');
    });
    document.getElementById('adminSectionStudentBtn')?.addEventListener('click', () => {
      openAuthModal('student-signin');
    });
    return;
  }

  if (!authSession.isAdmin) {
    container.innerHTML = `
      <div class="auth-gate-card">
        <h3 class="auth-gate-title">Student Account — Admin Access Restricted</h3>
        <p style="font-size:0.92rem;color:var(--ink-muted);max-width:64ch;">
          You are signed in as <strong>${escapeHtml(authSession.email)}</strong> with standard student access. Only accounts holding the server-assigned Firebase custom claim <span class="mono">role=admin</span> can create, edit, or delete events or view all student registrations.
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:12px;">
          <button type="button" class="btn btn-secondary" id="adminSwitchAccountBtn">Sign Out &amp; Use Admin Account</button>
          <button type="button" class="btn btn-ghost" data-open-drawer="passes">View My Student Registrations</button>
        </div>
      </div>
    `;
    document.getElementById('adminSwitchAccountBtn')?.addEventListener('click', async () => {
      await signOutAccount();
      openAuthModal('admin-signin');
    });
    return;
  }

  // Verified role=admin Dashboard
  container.innerHTML = `
    <div class="admin-shell">
      <div class="admin-topbar">
        <div class="admin-identity">
          <strong>Admin Dashboard · Verified role=admin</strong>
          <span>${escapeHtml(authSession.email)} · Writes enforced by Firestore Security Rules</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
          <button type="button" class="btn btn-primary btn-sm" id="adminNewEventBtn">+ Create Event</button>
          <button type="button" class="btn btn-secondary btn-sm" id="adminRefreshBtn">Refresh</button>
          <button type="button" class="btn btn-ghost btn-sm" id="adminSignOutBtn">Sign Out</button>
        </div>
      </div>

      <div class="segmented" role="tablist" aria-label="Admin dashboard tabs">
        <button type="button" class="seg-btn" role="tab" data-admin-tab="events" aria-pressed="${adminTab === 'events'}">
          Manage Events (${adminEvents.length})
        </button>
        <button type="button" class="seg-btn" role="tab" data-admin-tab="registrations" aria-pressed="${adminTab === 'registrations'}">
          All Registrations (${adminRegistrations.length})
        </button>
        <button type="button" class="seg-btn" role="tab" data-admin-tab="roles" aria-pressed="${adminTab === 'roles'}">
          Admin Roles
        </button>
      </div>

      ${adminError ? `<div class="notice notice-warm">${escapeHtml(adminError)}</div>` : ''}
      ${adminLoading ? `<div class="loading-state">Loading Firestore admin records…</div>` : renderAdminTabBody()}
    </div>
  `;

  document.getElementById('adminNewEventBtn')?.addEventListener('click', () => {
    editingEventId = null;
    openAdminEventModal();
  });
  document.getElementById('adminRefreshBtn')?.addEventListener('click', () => {
    void refreshAdminData();
    void refreshPublishedEvents();
  });
  document.getElementById('adminSignOutBtn')?.addEventListener('click', async () => {
    await signOutAccount();
    showToast('Signed out');
  });
  container.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      adminTab = btn.dataset.adminTab as AdminTab;
      renderAdminSection();
    });
  });

  wireAdminTabHandlers(container);
}

function renderAdminTabBody(): string {
  if (adminTab === 'events') {
    if (adminEvents.length === 0) {
      return `
        <div class="empty-state">
          <h3>No events in Firestore yet</h3>
          <p>Create your first campus event or seed the 10 curated Chennai sample events once.</p>
          <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;">
            <button type="button" class="btn btn-primary btn-sm" id="seedSampleEventsBtn">Seed 10 Chennai Sample Events</button>
            <button type="button" class="btn btn-secondary btn-sm" id="emptyCreateEventBtn">Create Event Manually</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Event</th>
              <th>College</th>
              <th>Date</th>
              <th>Fee</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${adminEvents
              .map(
                (ev) => `
                <tr>
                  <td>
                    <strong style="color:var(--surface-deep);">${escapeHtml(ev.title)}</strong><br>
                    <span style="font-size:0.78rem;color:var(--ink-subtle);">${escapeHtml(ev.category)} · ${ev.seatsLeft}/${ev.capacity} seats</span>
                  </td>
                  <td>${escapeHtml(ev.collegeName)}</td>
                  <td class="tabular">${escapeHtml(ev.isoDate)}</td>
                  <td class="mono">${escapeHtml(formatInr(ev.feeInr))}</td>
                  <td>
                    <span class="${ev.status === 'published' ? 'status-text-published' : 'status-text-draft'}">
                      ${ev.status === 'published' ? 'Published' : 'Draft'}
                    </span>
                  </td>
                  <td>
                    <div class="admin-row-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-admin-edit="${escapeHtml(ev.id)}">Edit</button>
                      <button type="button" class="danger-text-btn" data-admin-delete="${escapeHtml(ev.id)}">Delete</button>
                    </div>
                  </td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  if (adminTab === 'registrations') {
    if (adminRegistrations.length === 0) {
      return `
        <div class="empty-state">
          <h3>No student registrations yet</h3>
          <p>Registrations created by authenticated students appear here in Firestore.</p>
        </div>
      `;
    }

    return `
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Pass ID</th>
              <th>Student</th>
              <th>Event</th>
              <th>Fee</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${adminRegistrations
              .map((rec) => {
                const rid = rec.id ?? rec.confirmationId;
                return `
                  <tr>
                    <td class="mono" style="font-size:0.8rem;color:var(--accent);font-weight:600;">${escapeHtml(rec.confirmationId)}</td>
                    <td>
                      <strong>${escapeHtml(rec.studentName)}</strong><br>
                      <span style="font-size:0.78rem;color:var(--ink-subtle);">${escapeHtml(rec.studentEmail)} · ${escapeHtml(rec.studentCollege)}</span>
                    </td>
                    <td>
                      ${escapeHtml(rec.eventTitle)}<br>
                      <span style="font-size:0.78rem;color:var(--ink-subtle);">${escapeHtml(rec.collegeHosted)}</span>
                    </td>
                    <td class="mono">${escapeHtml(formatInr(rec.feeInr))}<br><span style="font-size:0.74rem;color:var(--ink-subtle);">${escapeHtml(rec.paymentMethod)}</span></td>
                    <td>
                      <select class="select" style="min-height:36px;padding:4px 8px;min-width:168px;" data-reg-status="${escapeHtml(rid)}" aria-label="Status for ${escapeHtml(rec.confirmationId)}">
                        ${(['Free (Simulated)', 'Paid (Simulated)', 'Confirmed by Admin', 'Cancelled'] as RegistrationStatus[])
                          .map(
                            (st) =>
                              `<option value="${escapeHtml(st)}" ${rec.paymentStatus === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
                          )
                          .join('')}
                      </select>
                    </td>
                    <td>
                      <button type="button" class="danger-text-btn" data-reg-delete="${escapeHtml(rid)}">Delete</button>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // Admin Roles Tab (invokes trusted setAdminRole Cloud Function)
  return `
    <div class="auth-gate-card">
      <h3 class="auth-gate-title">Manage Admin Custom Claims</h3>
      <p style="font-size:0.9rem;color:var(--ink-muted);max-width:65ch;">
        Calls the trusted <span class="mono">setAdminRole</span> Firebase Admin SDK Cloud Function (<span class="mono">functions/src/index.ts</span>) to grant or revoke <span class="mono">role=admin</span> on an existing Firebase Auth account. The user must sign out and sign back in after a claim update.
      </p>
      <form id="adminRoleForm" class="form-grid" style="max-width:520px;">
        <div class="field">
          <label class="field-label" for="roleTargetEmail">Existing Firebase user email</label>
          <input class="input" id="roleTargetEmail" type="email" placeholder="coordinator@college.edu.in" required>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;">
          <button type="submit" class="btn btn-primary" data-role-action="grant">Grant role=admin</button>
          <button type="button" class="btn btn-secondary" id="revokeRoleBtn">Revoke role=admin</button>
        </div>
        <div id="roleActionFeedback" role="status" aria-live="polite"></div>
      </form>
      <div class="setup-code-box"># First admin bootstrap (CLI with Application Default Credentials):
gcloud auth application-default login
export GOOGLE_CLOUD_PROJECT="your-firebase-project-id"
node functions/scripts/grant-first-admin.mjs admin@yourcollege.edu.in</div>
    </div>
  `;
}

function wireAdminTabHandlers(container: HTMLElement): void {
  document.getElementById('seedSampleEventsBtn')?.addEventListener('click', async () => {
    try {
      const count = await seedInitialEventsAsAdmin();
      showToast(`Seeded ${count} Chennai events in Firestore`);
      await Promise.all([refreshAdminData(), refreshPublishedEvents()]);
    } catch (err) {
      showToast(err instanceof Error ? 'Seeding failed.' : 'Seeding error.');
    }
  });

  document.getElementById('emptyCreateEventBtn')?.addEventListener('click', () => {
    editingEventId = null;
    openAdminEventModal();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-admin-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      editingEventId = btn.dataset.adminEdit ?? null;
      openAdminEventModal();
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-admin-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.adminDelete;
      if (!id) return;
      const ev = adminEvents.find((e) => e.id === id);
      if (btn.dataset.armed !== 'true') {
        btn.dataset.armed = 'true';
        btn.textContent = 'Confirm?';
        window.setTimeout(() => {
          btn.dataset.armed = 'false';
          btn.textContent = 'Delete';
        }, 3500);
        return;
      }
      try {
        await deleteEventDoc(id);
        showToast(`Deleted "${ev?.title ?? id}" from Firestore`);
        await Promise.all([refreshAdminData(), refreshPublishedEvents()]);
      } catch {
        showToast('Could not delete event.');
      }
    });
  });

  container.querySelectorAll<HTMLSelectElement>('[data-reg-status]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const regId = sel.dataset.regStatus;
      if (!regId) return;
      try {
        await updateRegistrationStatusAsAdmin(regId, sel.value as RegistrationStatus);
        showToast(`Updated status to ${sel.value}`);
        await refreshAdminData();
      } catch {
        showToast('Failed to update registration status.');
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-reg-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const regId = btn.dataset.regDelete;
      if (!regId) return;
      if (btn.dataset.armed !== 'true') {
        btn.dataset.armed = 'true';
        btn.textContent = 'Confirm?';
        window.setTimeout(() => {
          btn.dataset.armed = 'false';
          btn.textContent = 'Delete';
        }, 3500);
        return;
      }
      try {
        await deleteRegistrationAsAdmin(regId);
        showToast('Registration deleted');
        await refreshAdminData();
      } catch {
        showToast('Failed to delete registration.');
      }
    });
  });

  const roleForm = document.getElementById('adminRoleForm') as HTMLFormElement | null;
  const runRoleCall = async (grant: boolean) => {
    const emailInput = document.getElementById('roleTargetEmail') as HTMLInputElement | null;
    const fb = document.getElementById('roleActionFeedback');
    const email = emailInput?.value.trim() ?? '';
    if (!email || !fb) return;
    fb.innerHTML = `<span style="font-size:0.84rem;color:var(--ink-subtle);">Calling setAdminRole Cloud Function…</span>`;
    try {
      const res = await invokeSetAdminRole(email, grant);
      fb.innerHTML = `<div class="notice notice-success">${escapeHtml(res.message)}</div>`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud Function call failed.';
      fb.innerHTML = `<div class="notice notice-warm">${escapeHtml(msg)}</div>`;
    }
  };

  roleForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    void runRoleCall(true);
  });
  document.getElementById('revokeRoleBtn')?.addEventListener('click', () => {
    void runRoleCall(false);
  });
}

/* ==========================================================================
   File Upload Preview Helper (Local Preview Only)
   ========================================================================== */
function readFileAsMeta(file: File): Promise<UploadedFileMeta> {
  return new Promise((resolve, reject) => {
    const maxBytes = 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      reject(new Error('File exceeds 5 MB limit. Please select a smaller image or PDF.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      resolve({
        name: file.name,
        sizeBytes: file.size,
        sizeLabel: formatBytes(file.size),
        type: file.type || 'application/octet-stream',
        isImage: file.type.startsWith('image/'),
        dataUrl,
      });
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function renderUploadControl(
  containerId: string,
  inputId: string,
  meta: UploadedFileMeta | null,
  labelTitle: string,
  onChange: (next: UploadedFileMeta | null) => void
): void {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (!meta) {
    container.innerHTML = `
      <div class="upload-zone" id="${containerId}-drop">
        <input type="file" id="${inputId}" accept="image/*,.pdf,.doc,.docx,.txt">
        <span class="upload-zone-title">${escapeHtml(labelTitle)}</span>
        <span class="upload-zone-sub">Local preview only · max 5 MB</span>
      </div>
      <span class="field-error" id="${containerId}-err"></span>
    `;
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    const drop = document.getElementById(`${containerId}-drop`);
    const errEl = document.getElementById(`${containerId}-err`);
    const handleFile = async (file: File | undefined) => {
      if (!file) return;
      if (errEl) errEl.textContent = '';
      try {
        onChange(await readFileAsMeta(file));
      } catch (err) {
        if (errEl) errEl.textContent = err instanceof Error ? err.message : 'Upload error.';
      }
    };
    input?.addEventListener('change', () => void handleFile(input.files?.[0]));
    drop?.addEventListener('dragover', (e) => {
      e.preventDefault();
      drop.classList.add('is-dragover');
    });
    drop?.addEventListener('dragleave', () => drop.classList.remove('is-dragover'));
    drop?.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('is-dragover');
      void handleFile(e.dataTransfer?.files?.[0]);
    });
  } else {
    container.innerHTML = `
      <div class="upload-preview">
        <div class="upload-preview-thumb">
          ${meta.isImage ? `<img src="${escapeHtml(meta.dataUrl)}" alt="Preview of ${escapeHtml(meta.name)}">` : docIcon()}
        </div>
        <div class="upload-preview-meta">
          <span class="upload-preview-name">${escapeHtml(meta.name)}</span>
          <span class="upload-preview-size">${escapeHtml(meta.sizeLabel)} · Previewed locally only</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="${containerId}-remove">Remove</button>
      </div>
      ${meta.isImage ? `<div class="upload-full-preview"><img src="${escapeHtml(meta.dataUrl)}" alt="Full preview of ${escapeHtml(meta.name)}"></div>` : ''}
    `;
    document.getElementById(`${containerId}-remove`)?.addEventListener('click', () => onChange(null));
  }
}

/* ==========================================================================
   Modal Management
   ========================================================================== */
function isModalHidden(): boolean {
  const el = document.getElementById('modalBackdrop');
  return !el || Boolean(el.hidden);
}

function showModalBackdrop(): void {
  const backdrop = document.getElementById('modalBackdrop');
  if (!backdrop) return;
  backdrop.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => backdrop.classList.add('is-open'));
}

function closeModal(): void {
  const backdrop = document.getElementById('modalBackdrop');
  if (!backdrop) return;
  backdrop.classList.remove('is-open');
  document.body.classList.remove('modal-open');
  window.setTimeout(() => {
    backdrop.hidden = true;
  }, 180);
}

function openSetupModal(): void {
  modalMode = 'setup';
  showModalBackdrop();
  renderModal();
}

function openAuthModal(tab: AuthTab = 'student-signin'): void {
  authTab = tab;
  authFormError = '';
  modalMode = isFirebaseConfigured ? 'auth' : 'setup';
  showModalBackdrop();
  renderModal();
}

function openAdminEventModal(): void {
  if (!authSession?.isAdmin) {
    openAuthModal('admin-signin');
    return;
  }
  modalMode = 'admin-event-form';
  showModalBackdrop();
  renderModal();
}

function openEventModal(eventId: string, mode: 'detail' | 'register' = 'detail'): void {
  const event = findEvent(eventId);
  if (!event) return;

  if (mode === 'register') {
    if (!isFirebaseConfigured) {
      openSetupModal();
      return;
    }
    if (!authSession) {
      activeEventId = eventId;
      openAuthModal('student-signin');
      showToast('Sign in with a student account to register');
      return;
    }
    draftReg = createEmptyDraft();
    latestConfirmation = null;
  }

  activeEventId = eventId;
  modalMode = mode;
  showModalBackdrop();
  renderModal();
}

function renderModal(): void {
  const titleEl = document.getElementById('modalTitle');
  const bodyEl = document.getElementById('modalBody');
  const footerEl = document.getElementById('modalFooter');
  if (!titleEl || !bodyEl || !footerEl) return;

  if (modalMode === 'setup') {
    titleEl.textContent = 'Firebase Setup Required';
    bodyEl.innerHTML = renderSetupChecklistMarkup();
    footerEl.innerHTML = `<button type="button" class="btn btn-primary" id="setupCloseBtn">Close</button>`;
    document.getElementById('setupCloseBtn')?.addEventListener('click', closeModal);
    return;
  }

  if (modalMode === 'auth') {
    renderAuthModal(titleEl, bodyEl, footerEl);
    return;
  }

  if (modalMode === 'admin-event-form') {
    renderAdminEventFormModal(titleEl, bodyEl, footerEl);
    return;
  }

  if (!activeEventId) return;
  const event = findEvent(activeEventId);
  if (!event) return;

  if (modalMode === 'detail') {
    const isLiked = prefs.likedIds.includes(event.id);
    const isSaved = prefs.savedIds.includes(event.id);
    titleEl.textContent = event.title;
    bodyEl.innerHTML = `
      <div class="detail-media">${renderEventMediaMarkup(event, true)}</div>
      <div class="detail-facts">
        <div><div class="fact-label">Host College</div><div class="fact-value">${escapeHtml(event.collegeName)}</div></div>
        <div><div class="fact-label">Category</div><div class="fact-value">${escapeHtml(event.category)}</div></div>
        <div><div class="fact-label">Entry Fee</div><div class="fact-value mono">${escapeHtml(formatInr(event.feeInr))}</div></div>
        <div><div class="fact-label">Date</div><div class="fact-value">${escapeHtml(event.dateLabel)}</div></div>
        <div><div class="fact-label">Time</div><div class="fact-value">${escapeHtml(event.timeLabel)}</div></div>
        <div><div class="fact-label">Availability</div><div class="fact-value tabular">${event.seatsLeft} / ${event.capacity} seats</div></div>
      </div>

      <div>
        <h3 style="font-family:var(--font-display);font-size:1.05rem;color:var(--surface-deep);margin-bottom:6px;">About this event</h3>
        <p style="font-size:0.92rem;line-height:1.6;color:var(--ink-muted);">${escapeHtml(event.description)}</p>
        <p style="font-size:0.84rem;color:var(--ink-subtle);margin-top:8px;">Organized by <strong>${escapeHtml(event.club)}</strong> · ${escapeHtml(event.venue)}</p>
      </div>

      <div>
        <h3 style="font-family:var(--font-display);font-size:1.05rem;color:var(--surface-deep);margin-bottom:8px;">Program Schedule</h3>
        <div class="agenda-list">
          ${event.agenda
            .map((item) => `<div class="agenda-item"><span class="agenda-time">${escapeHtml(item.time)}</span><span>${escapeHtml(item.label)}</span></div>`)
            .join('')}
        </div>
      </div>

      <div class="notice"><strong>Good to know:</strong> ${escapeHtml(event.requirements)}</div>
    `;

    footerEl.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm" id="modalLikeBtn">${isLiked ? 'Liked' : 'Like'}</button>
      <button type="button" class="btn btn-secondary btn-sm" id="modalSaveBtn">${isSaved ? 'Saved' : 'Save'}</button>
      <button type="button" class="btn btn-primary" id="modalStartRegBtn">
        ${!isFirebaseConfigured ? 'Setup Required to Register' : event.feeInr === 0 ? 'Apply (Free · Simulated)' : `Register (${formatInr(event.feeInr)} · Demo)`}
      </button>
    `;

    document.getElementById('modalLikeBtn')?.addEventListener('click', () => toggleLike(event.id));
    document.getElementById('modalSaveBtn')?.addEventListener('click', () => toggleSave(event.id));
    document.getElementById('modalStartRegBtn')?.addEventListener('click', () => {
      openEventModal(event.id, 'register');
    });
    return;
  }

  if (modalMode === 'register') {
    const isPaid = event.feeInr > 0;
    titleEl.textContent = isPaid ? 'Register for Event' : 'Apply for Free Event';

    bodyEl.innerHTML = `
      <div class="step-rail">
        <span class="is-current">1. Student Details</span>
        <span aria-hidden="true">/</span>
        ${isPaid ? `<span>2. Demo Checkout</span><span aria-hidden="true">/</span><span>3. CC-CHN Pass</span>` : `<span>2. CC-CHN Pass</span>`}
      </div>

      <div class="checkout-summary" style="padding:14px 16px;">
        <div class="checkout-row">
          <span><strong>${escapeHtml(event.title)}</strong></span>
          <span class="mono" style="font-weight:600;color:var(--surface-deep);">${escapeHtml(formatInr(event.feeInr))}</span>
        </div>
        <div class="checkout-row" style="font-size:0.81rem;">
          <span>${escapeHtml(event.collegeName)} · ${escapeHtml(event.dateLabel)}</span>
        </div>
      </div>

      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="regName">Student full name</label>
          <input class="input" id="regName" type="text" placeholder="e.g., Kavya Subramanian" value="${escapeHtml(draftReg.studentName)}">
          <span class="field-error" id="err-regName"></span>
        </div>

        <div class="field">
          <label class="field-label" for="regEmail">Email address</label>
          <input class="input" id="regEmail" type="email" placeholder="you@college.edu.in" value="${escapeHtml(draftReg.studentEmail)}">
          <span class="field-error" id="err-regEmail"></span>
        </div>

        <div class="field">
          <label class="field-label" for="regCollege">Your Chennai college</label>
          <select class="select" id="regCollege">
            ${CHENNAI_COLLEGES.map(
              (c) => `<option value="${escapeHtml(c.name)}" ${draftReg.studentCollege === c.name ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
            ).join('')}
            <option value="${OTHER_COLLEGE_VALUE}" ${draftReg.studentCollege === OTHER_COLLEGE_VALUE ? 'selected' : ''}>Other Chennai college</option>
          </select>
        </div>

        <div class="field" id="customCollegeField" ${draftReg.studentCollege === OTHER_COLLEGE_VALUE ? '' : 'hidden'}>
          <label class="field-label" for="regCustomCollege">Enter college name</label>
          <input class="input" id="regCustomCollege" type="text" placeholder="e.g., Presidency College, Chennai" value="${escapeHtml(draftReg.customCollege)}">
          <span class="field-error" id="err-regCustomCollege"></span>
        </div>

        <div class="field">
          <span class="field-label">Upload poster, sketch, or document (optional)</span>
          <div id="regUploadArea"></div>
          <span class="field-hint">Image preview stays local in your browser. Only filename and size metadata are saved in Firestore.</span>
        </div>
      </div>

      <div class="notice notice-warm">
        <strong>Simulated registration status:</strong> Record is saved under your authenticated Firebase account in Firestore with a <span class="mono">CC-CHN</span> confirmation ID, clearly marked as simulated.
      </div>
    `;

    footerEl.innerHTML = `
      <button type="button" class="btn btn-ghost" id="regBackBtn">Back</button>
      <button type="button" class="btn btn-primary" id="regContinueBtn">
        ${isPaid ? `Continue to Demo Checkout (${formatInr(event.feeInr)})` : 'Submit Simulated Application'}
      </button>
    `;

    const collegeSelect = document.getElementById('regCollege') as HTMLSelectElement | null;
    const customWrap = document.getElementById('customCollegeField');
    collegeSelect?.addEventListener('change', () => {
      draftReg.studentCollege = collegeSelect.value;
      if (customWrap) customWrap.hidden = collegeSelect.value !== OTHER_COLLEGE_VALUE;
    });

    const syncDraft = () => {
      draftReg.studentName = (document.getElementById('regName') as HTMLInputElement | null)?.value ?? '';
      draftReg.studentEmail = (document.getElementById('regEmail') as HTMLInputElement | null)?.value ?? '';
      draftReg.studentCollege = (document.getElementById('regCollege') as HTMLSelectElement | null)?.value ?? CHENNAI_COLLEGES[0].name;
      draftReg.customCollege = (document.getElementById('regCustomCollege') as HTMLInputElement | null)?.value ?? '';
    };

    renderUploadControl('regUploadArea', 'regFileInput', draftReg.attachment, 'Attach event poster or PDF brief', (next) => {
      syncDraft();
      draftReg.attachment = next;
      renderModal();
    });

    document.getElementById('regBackBtn')?.addEventListener('click', () => {
      syncDraft();
      modalMode = 'detail';
      renderModal();
    });

    document.getElementById('regContinueBtn')?.addEventListener('click', () => {
      syncDraft();
      let valid = true;
      const setErr = (id: string, msg: string) => {
        const el = document.getElementById(id);
        if (el) el.textContent = msg;
        if (msg) valid = false;
      };
      setErr('err-regName', draftReg.studentName.trim().length < 2 ? 'Enter your full name.' : '');
      setErr('err-regEmail', !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draftReg.studentEmail.trim()) ? 'Enter a valid email address.' : '');
      setErr('err-regCustomCollege', draftReg.studentCollege === OTHER_COLLEGE_VALUE && draftReg.customCollege.trim().length < 2 ? 'Enter your college name.' : '');
      if (!valid) return;

      if (isPaid) {
        modalMode = 'checkout';
        renderModal();
      } else {
        void completeRegistration(event);
      }
    });
    return;
  }

  if (modalMode === 'checkout') {
    const resolvedCollege =
      draftReg.studentCollege === OTHER_COLLEGE_VALUE ? draftReg.customCollege.trim() : draftReg.studentCollege;

    titleEl.textContent = 'Simulated Demo Checkout';
    bodyEl.innerHTML = `
      <div class="step-rail">
        <span class="is-done">1. Student Details</span>
        <span aria-hidden="true">/</span>
        <span class="is-current">2. Demo Checkout</span>
        <span aria-hidden="true">/</span>
        <span>3. CC-CHN Pass</span>
      </div>

      <div class="notice notice-warm">
        <strong>Simulated Payment — No Real Money Charged:</strong> Do <strong>not</strong> enter real card numbers, CVV codes, UPI PINs, or net banking passwords.
      </div>

      <div class="checkout-summary">
        <div class="checkout-row"><span>Payer name</span><strong>${escapeHtml(draftReg.studentName.trim())}</strong></div>
        <div class="checkout-row"><span>Email</span><span>${escapeHtml(draftReg.studentEmail.trim())}</span></div>
        <div class="checkout-row"><span>College</span><span>${escapeHtml(resolvedCollege)}</span></div>
        <div class="checkout-row"><span>Event</span><span>${escapeHtml(event.title)}</span></div>
        <div class="checkout-row checkout-total"><span>Simulated fee (INR)</span><span class="mono">${escapeHtml(formatInr(event.feeInr))}</span></div>
      </div>

      <div class="field">
        <span class="field-label">Choose simulated payment method (no credentials collected)</span>
        <div class="pay-methods" role="radiogroup">
          ${renderPayOption('UPI', 'UPI (Simulated)', 'Preview GPay / PhonePe / BHIM flow — no UPI ID required')}
          ${renderPayOption('Card', 'Debit / Credit Card (Simulated)', 'Preview card checkout — no card number collected')}
          ${renderPayOption('Net Banking', 'Net Banking (Simulated)', 'Preview bank redirect — no credentials collected')}
        </div>
      </div>
    `;

    footerEl.innerHTML = `
      <button type="button" class="btn btn-ghost" id="checkoutBackBtn">Back</button>
      <button type="button" class="btn btn-warm" id="simulatePayBtn">Complete Simulated Payment (${escapeHtml(formatInr(event.feeInr))})</button>
    `;

    bodyEl.querySelectorAll<HTMLButtonElement>('[data-pay-method]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draftReg.paymentMethod = btn.dataset.payMethod as PaymentMethod;
        renderModal();
      });
    });
    document.getElementById('checkoutBackBtn')?.addEventListener('click', () => {
      modalMode = 'register';
      renderModal();
    });
    document.getElementById('simulatePayBtn')?.addEventListener('click', () => {
      void completeRegistration(event);
    });
    return;
  }

  if (modalMode === 'confirmation' && latestConfirmation) {
    const rec = latestConfirmation;
    titleEl.textContent = 'Registration Saved to Firestore';
    bodyEl.innerHTML = `
      <div class="notice notice-success">
        <strong>Saved to your Firebase account.</strong> Payment and pass status are marked simulated for demo purposes — no real money was charged.
      </div>
      <div class="ticket-card">
        <div class="ticket-top">
          <div><div class="ticket-label">Confirmation ID</div><div class="ticket-id">${escapeHtml(rec.confirmationId)}</div></div>
          <div style="text-align:right;"><div class="ticket-label">Fee Summary</div><div class="mono" style="font-size:1rem;font-weight:600;">${escapeHtml(formatInr(rec.feeInr))}</div></div>
        </div>
        <div class="ticket-body">
          <div class="ticket-full"><div class="fact-label">Event</div><div class="fact-value" style="font-family:var(--font-display);font-size:1.1rem;color:var(--surface-deep);">${escapeHtml(rec.eventTitle)}</div></div>
          <div><div class="fact-label">Student Name</div><div class="fact-value">${escapeHtml(rec.studentName)}</div></div>
          <div><div class="fact-label">Student College</div><div class="fact-value">${escapeHtml(rec.studentCollege)}</div></div>
          <div><div class="fact-label">Email</div><div class="fact-value" style="word-break:break-word;">${escapeHtml(rec.studentEmail)}</div></div>
          <div><div class="fact-label">Status</div><div class="fact-value">${escapeHtml(rec.paymentStatus)}${rec.paymentMethod !== 'None' ? ` · ${escapeHtml(rec.paymentMethod)}` : ''}</div></div>
          <div class="ticket-divider"></div>
          <div><div class="fact-label">Host Campus &amp; Date</div><div class="fact-value">${escapeHtml(rec.collegeHosted)} · ${escapeHtml(rec.dateLabel)}</div></div>
          <div><div class="fact-label">Venue &amp; Time</div><div class="fact-value">${escapeHtml(rec.venue)} · ${escapeHtml(rec.timeLabel)}</div></div>
        </div>
      </div>
    `;
    footerEl.innerHTML = `
      <button type="button" class="btn btn-secondary" id="copyIdBtn">Copy ID</button>
      <button type="button" class="btn btn-ghost" id="viewAllPassesBtn">My Registrations</button>
      <button type="button" class="btn btn-primary" id="doneModalBtn">Done</button>
    `;
    document.getElementById('copyIdBtn')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(rec.confirmationId).catch(() => {});
      showToast(`Copied ${rec.confirmationId}`);
    });
    document.getElementById('viewAllPassesBtn')?.addEventListener('click', () => {
      closeModal();
      openDrawer('passes');
    });
    document.getElementById('doneModalBtn')?.addEventListener('click', closeModal);
  }
}

function renderAuthModal(titleEl: HTMLElement, bodyEl: HTMLElement, footerEl: HTMLElement): void {
  if (authSession) {
    titleEl.textContent = authSession.isAdmin ? 'Admin Account' : 'Student Account';
    bodyEl.innerHTML = `
      <div class="account-summary-box">
        <div>
          <strong>${escapeHtml(authSession.displayName)}</strong><br>
          <span style="color:var(--ink-subtle);">${escapeHtml(authSession.email)}</span>
        </div>
        <span style="font-family:var(--font-mono);font-size:0.78rem;color:var(--accent);font-weight:600;">
          ${authSession.isAdmin ? 'claim: role=admin' : 'role: student'}
        </span>
      </div>
      <div class="notice">
        ${
          authSession.isAdmin
            ? 'Your Firebase ID token contains the verified server-assigned <strong>role=admin</strong> custom claim. You can manage all events and registrations in the Admin Dashboard.'
            : 'Standard student accounts can browse events, create registrations, and read only their own registration records. Admin privileges cannot be self-assigned.'
        }
      </div>
    `;
    footerEl.innerHTML = `
      <button type="button" class="btn btn-ghost" id="acctSignOutBtn">Sign Out</button>
      ${
        authSession.isAdmin
          ? `<button type="button" class="btn btn-primary" id="acctOpenAdminBtn">Go to Admin Dashboard</button>`
          : `<button type="button" class="btn btn-primary" id="acctOpenPassesBtn">My Registrations</button>`
      }
    `;
    document.getElementById('acctSignOutBtn')?.addEventListener('click', async () => {
      await signOutAccount();
      closeModal();
      showToast('Signed out');
    });
    document.getElementById('acctOpenAdminBtn')?.addEventListener('click', () => {
      closeModal();
      document.getElementById('admin')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('acctOpenPassesBtn')?.addEventListener('click', () => {
      closeModal();
      openDrawer('passes');
    });
    return;
  }

  titleEl.textContent =
    authTab === 'admin-signin'
      ? 'Admin Sign In'
      : authTab === 'student-signup'
      ? 'Create Student Account'
      : 'Student Sign In';

  bodyEl.innerHTML = `
    <div class="auth-tabs" role="tablist" aria-label="Account mode">
      <button type="button" class="auth-tab" role="tab" aria-selected="${authTab === 'student-signin'}" data-auth-tab="student-signin">Student Sign In</button>
      <button type="button" class="auth-tab" role="tab" aria-selected="${authTab === 'student-signup'}" data-auth-tab="student-signup">Create Student</button>
      <button type="button" class="auth-tab" role="tab" aria-selected="${authTab === 'admin-signin'}" data-auth-tab="admin-signin">Admin Sign In</button>
    </div>

    <div class="notice ${authTab === 'admin-signin' ? 'notice-warm' : ''}">
      ${
        authTab === 'admin-signin'
          ? '<strong>Restricted admin access:</strong> Admin accounts cannot be created from this page. Sign in requires a Firebase custom claim <span class="mono">role=admin</span> set by the trusted Admin SDK Cloud Function.'
          : authTab === 'student-signup'
          ? 'Creates a standard <strong>student</strong> Firebase Auth account. New accounts never receive admin permissions.'
          : 'Sign in with your student Firebase account to register for events and view your personal registration history.'
      }
    </div>

    <form class="form-grid" id="authModalForm">
      ${
        authTab === 'student-signup'
          ? `<div class="field">
               <label class="field-label" for="authFullName">Full name</label>
               <input class="input" id="authFullName" type="text" placeholder="e.g., Arjun Krishnan" required>
             </div>`
          : ''
      }
      <div class="field">
        <label class="field-label" for="authEmail">Email address</label>
        <input class="input" id="authEmail" type="email" placeholder="you@college.edu.in" autocomplete="email" required>
      </div>
      <div class="field">
        <label class="field-label" for="authPassword">Password</label>
        <input class="input" id="authPassword" type="password" placeholder="${authTab === 'student-signup' ? 'At least 6 characters' : 'Enter password'}" autocomplete="${authTab === 'student-signup' ? 'new-password' : 'current-password'}" required>
      </div>
      ${authFormError ? `<div class="notice notice-warm" role="alert">${escapeHtml(authFormError)}</div>` : ''}
    </form>
  `;

  footerEl.innerHTML = `
    <button type="button" class="btn btn-ghost" id="authCancelBtn">Cancel</button>
    <button type="submit" form="authModalForm" class="btn btn-primary" ${authSubmitting ? 'disabled' : ''}>
      ${
        authSubmitting
          ? 'Verifying…'
          : authTab === 'admin-signin'
          ? 'Verify Admin Sign In'
          : authTab === 'student-signup'
          ? 'Create Student Account'
          : 'Sign In as Student'
      }
    </button>
  `;

  bodyEl.querySelectorAll<HTMLButtonElement>('[data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      authTab = btn.dataset.authTab as AuthTab;
      authFormError = '';
      renderModal();
    });
  });

  document.getElementById('authCancelBtn')?.addEventListener('click', closeModal);

  document.getElementById('authModalForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (authSubmitting) return;
    authFormError = '';
    const email = (document.getElementById('authEmail') as HTMLInputElement).value;
    const password = (document.getElementById('authPassword') as HTMLInputElement).value;
    const fullName = (document.getElementById('authFullName') as HTMLInputElement | null)?.value ?? '';

    authSubmitting = true;
    renderModal();
    try {
      if (authTab === 'student-signup') {
        await studentSignUp(fullName, email, password);
        showToast('Student account created');
      } else if (authTab === 'student-signin') {
        await studentSignIn(email, password);
        showToast('Signed in as student');
      } else {
        await adminSignIn(email, password);
        showToast('Verified role=admin sign-in');
      }
      authSubmitting = false;
      closeModal();
      if (authTab === 'admin-signin') {
        document.getElementById('admin')?.scrollIntoView({ behavior: 'smooth' });
      }
    } catch (err) {
      authSubmitting = false;
      authFormError = friendlyAuthError(err);
      renderModal();
    }
  });
}

function renderAdminEventFormModal(
  titleEl: HTMLElement,
  bodyEl: HTMLElement,
  footerEl: HTMLElement
): void {
  const existing = editingEventId ? adminEvents.find((e) => e.id === editingEventId) : null;
  titleEl.textContent = existing ? 'Edit Firestore Event' : 'Create Firestore Event';

  bodyEl.innerHTML = `
    <form class="form-grid" id="adminEventForm">
      <div class="field">
        <label class="field-label" for="aeTitle">Event title</label>
        <input class="input" id="aeTitle" type="text" value="${escapeHtml(existing?.title ?? '')}" required>
      </div>
      <div class="form-grid form-grid-2">
        <div class="field">
          <label class="field-label" for="aeCollege">Host college</label>
          <select class="select" id="aeCollege">
            ${CHENNAI_COLLEGES.map(
              (c) => `<option value="${c.id}" ${existing?.collegeId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
            ).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="aeCategory">Category</label>
          <select class="select" id="aeCategory">
            ${(['Creative', 'Learning', 'Social'] as EventCategory[])
              .map((cat) => `<option value="${cat}" ${existing?.category === cat ? 'selected' : ''}>${cat}</option>`)
              .join('')}
          </select>
        </div>
      </div>
      <div class="form-grid form-grid-2">
        <div class="field">
          <label class="field-label" for="aeDate">Date</label>
          <input class="input" id="aeDate" type="date" value="${escapeHtml(existing?.isoDate ?? '2027-03-14')}" required>
        </div>
        <div class="field">
          <label class="field-label" for="aeTime">Time label</label>
          <input class="input" id="aeTime" type="text" value="${escapeHtml(existing?.timeLabel ?? '10:00 AM – 1:00 PM')}" required>
        </div>
      </div>
      <div class="form-grid form-grid-2">
        <div class="field">
          <label class="field-label" for="aeFee">Entry fee (₹ INR)</label>
          <input class="input tabular" id="aeFee" type="number" min="0" max="50000" value="${existing?.feeInr ?? 0}" required>
        </div>
        <div class="field">
          <label class="field-label" for="aeStatus">Visibility</label>
          <select class="select" id="aeStatus">
            <option value="published" ${(existing?.status ?? 'published') === 'published' ? 'selected' : ''}>Published (public)</option>
            <option value="draft" ${existing?.status === 'draft' ? 'selected' : ''}>Draft (admin only)</option>
          </select>
        </div>
      </div>
      <div class="form-grid form-grid-2">
        <div class="field">
          <label class="field-label" for="aeCapacity">Capacity</label>
          <input class="input tabular" id="aeCapacity" type="number" min="1" max="10000" value="${existing?.capacity ?? 80}" required>
        </div>
        <div class="field">
          <label class="field-label" for="aeSeats">Seats left</label>
          <input class="input tabular" id="aeSeats" type="number" min="0" max="10000" value="${existing?.seatsLeft ?? 80}" required>
        </div>
      </div>
      <div class="form-grid form-grid-2">
        <div class="field">
          <label class="field-label" for="aeVenue">Venue</label>
          <input class="input" id="aeVenue" type="text" value="${escapeHtml(existing?.venue ?? '')}" required>
        </div>
        <div class="field">
          <label class="field-label" for="aeClub">Organizing club</label>
          <input class="input" id="aeClub" type="text" value="${escapeHtml(existing?.club ?? '')}" required>
        </div>
      </div>
      <div class="field">
        <label class="field-label" for="aeSummary">Short summary</label>
        <input class="input" id="aeSummary" type="text" maxlength="280" value="${escapeHtml(existing?.summary ?? '')}" required>
      </div>
      <div class="field">
        <label class="field-label" for="aeDesc">Full description</label>
        <textarea class="textarea" id="aeDesc" maxlength="2000" required>${escapeHtml(existing?.description ?? '')}</textarea>
      </div>
      <div class="form-grid form-grid-2">
        <div class="field">
          <label class="field-label" for="aePosterTheme">Poster theme</label>
          <select class="select" id="aePosterTheme">
            ${(['custom', 'wcc', 'stella', 'ssn', 'loyola-eco', 'anna-tide'] as PosterTheme[])
              .map((t) => `<option value="${t}" ${(existing?.posterTheme ?? 'custom') === t ? 'selected' : ''}>${t}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="aeImageUrl">Optional HTTPS image URL</label>
          <input class="input" id="aeImageUrl" type="url" placeholder="https://..." value="${escapeHtml(existing?.imageUrl?.startsWith('https://') ? existing.imageUrl : '')}">
        </div>
      </div>
      <div class="field">
        <label class="field-label" for="aeReq">Entry notes / requirements</label>
        <input class="input" id="aeReq" type="text" value="${escapeHtml(existing?.requirements ?? 'Carry a valid college ID card.')}">
      </div>
      <div id="aeError"></div>
    </form>
  `;

  footerEl.innerHTML = `
    <button type="button" class="btn btn-ghost" id="aeCancelBtn">Cancel</button>
    <button type="submit" form="adminEventForm" class="btn btn-primary">${existing ? 'Save Changes' : 'Create Event'}</button>
  `;

  document.getElementById('aeCancelBtn')?.addEventListener('click', closeModal);
  document.getElementById('adminEventForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('aeError');
    const collegeId = (document.getElementById('aeCollege') as HTMLSelectElement).value;
    const college = CHENNAI_COLLEGES.find((c) => c.id === collegeId) ?? CHENNAI_COLLEGES[0];
    const isoDate = (document.getElementById('aeDate') as HTMLInputElement).value;
    const capacity = Number((document.getElementById('aeCapacity') as HTMLInputElement).value);
    const seatsLeft = Number((document.getElementById('aeSeats') as HTMLInputElement).value);

    const payload: EventMutationInput = {
      title: (document.getElementById('aeTitle') as HTMLInputElement).value,
      collegeId: college.id,
      collegeName: college.name,
      category: (document.getElementById('aeCategory') as HTMLSelectElement).value as EventCategory,
      dateLabel: formatIsoDateLabel(isoDate),
      timeLabel: (document.getElementById('aeTime') as HTMLInputElement).value,
      isoDate,
      venue: (document.getElementById('aeVenue') as HTMLInputElement).value,
      feeInr: Number((document.getElementById('aeFee') as HTMLInputElement).value),
      capacity,
      seatsLeft: Math.min(capacity, seatsLeft),
      club: (document.getElementById('aeClub') as HTMLInputElement).value,
      summary: (document.getElementById('aeSummary') as HTMLInputElement).value,
      description: (document.getElementById('aeDesc') as HTMLTextAreaElement).value,
      requirements: (document.getElementById('aeReq') as HTMLInputElement).value,
      agenda: existing?.agenda?.length
        ? existing.agenda
        : [
            { time: '10:00 AM', label: 'Check-in and campus welcome' },
            { time: '10:30 AM', label: 'Main session and showcase' },
          ],
      baseLikes: existing?.baseLikes ?? 0,
      status: (document.getElementById('aeStatus') as HTMLSelectElement).value as EventStatus,
      posterTheme: (document.getElementById('aePosterTheme') as HTMLSelectElement).value as PosterTheme,
      imageUrl:
        (document.getElementById('aeImageUrl') as HTMLInputElement).value.trim() ||
        existing?.imageUrl,
      cropLeft: existing?.cropLeft,
    };

    try {
      if (existing) {
        await updateEventDoc(existing.id, payload);
        showToast('Event updated in Firestore');
      } else {
        const newId = `evt-${college.id}-${Date.now().toString(36)}`;
        await createEventDoc(newId, payload);
        showToast('Event created in Firestore');
      }
      closeModal();
      await Promise.all([refreshAdminData(), refreshPublishedEvents()]);
    } catch (err) {
      if (errBox) {
        errBox.innerHTML = `<div class="notice notice-warm">${escapeHtml(err instanceof Error ? 'Save failed. Verify all required fields and admin claim.' : 'Save error.')}</div>`;
      }
    }
  });
}

function renderPayOption(method: PaymentMethod, title: string, subtitle: string): string {
  const checked = draftReg.paymentMethod === method;
  return `
    <button type="button" class="pay-option" role="radio" aria-checked="${checked}" data-pay-method="${method}">
      <div>
        <div class="pay-option-title">${escapeHtml(title)}</div>
        <div class="pay-option-sub">${escapeHtml(subtitle)}</div>
      </div>
      <span class="pay-radio-dot" aria-hidden="true"></span>
    </button>
  `;
}

async function completeRegistration(event: CampusEvent): Promise<void> {
  if (!authSession) {
    openAuthModal('student-signin');
    return;
  }
  const resolvedCollege =
    draftReg.studentCollege === OTHER_COLLEGE_VALUE ? draftReg.customCollege.trim() : draftReg.studentCollege;
  const confirmationId = generateUniqueConfirmationId(myRegistrations);

  const record: RegistrationRecord = {
    confirmationId,
    userId: authSession.uid,
    eventId: event.id,
    eventTitle: event.title,
    collegeHosted: event.collegeName,
    dateLabel: event.dateLabel,
    timeLabel: event.timeLabel,
    venue: event.venue,
    studentName: draftReg.studentName.trim(),
    studentEmail: draftReg.studentEmail.trim(),
    studentCollege: resolvedCollege,
    feeInr: event.feeInr,
    paymentMethod: event.feeInr > 0 ? draftReg.paymentMethod : 'None',
    paymentStatus: event.feeInr > 0 ? 'Paid (Simulated)' : 'Free (Simulated)',
    createdAt: new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
    attachmentName: draftReg.attachment?.name,
    attachmentSize: draftReg.attachment?.sizeLabel,
  };

  try {
    const saved = await createRegistrationDoc(record);
    latestConfirmation = saved;
    myRegistrations.unshift(saved);
    draftReg = createEmptyDraft();
    modalMode = 'confirmation';
    updateStatsAndChrome();
    renderModal();
    if (!isDrawerHidden()) renderDrawerBody();
    if (authSession.isAdmin) void refreshAdminData();
    showToast(`Saved ${confirmationId} to Firestore`);
  } catch {
    showToast('Registration write denied. Confirm Firestore rules and sign-in state.');
  }
}

/* ==========================================================================
   Side Drawer: Saved Events & My Registrations (Firestore-backed)
   ========================================================================== */
function isDrawerHidden(): boolean {
  const el = document.getElementById('sideDrawer');
  return !el || Boolean(el.hidden);
}

function openDrawer(tab: DrawerTab): void {
  activeDrawerTab = tab;
  const backdrop = document.getElementById('drawerBackdrop');
  const drawer = document.getElementById('sideDrawer');
  if (!backdrop || !drawer) return;
  backdrop.hidden = false;
  drawer.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    drawer.classList.add('is-open');
  });
  renderDrawerBody();
}

function closeDrawer(): void {
  const backdrop = document.getElementById('drawerBackdrop');
  const drawer = document.getElementById('sideDrawer');
  if (!backdrop || !drawer) return;
  backdrop.classList.remove('is-open');
  drawer.classList.remove('is-open');
  document.body.classList.remove('modal-open');
  window.setTimeout(() => {
    backdrop.hidden = true;
    drawer.hidden = true;
  }, 200);
}

function renderDrawerBody(): void {
  const tabSaved = document.getElementById('tabSaved');
  const tabPasses = document.getElementById('tabPasses');
  const body = document.getElementById('drawerBody');
  const heading = document.getElementById('drawerHeading');
  if (!body) return;

  tabSaved?.setAttribute('aria-selected', String(activeDrawerTab === 'saved'));
  tabPasses?.setAttribute('aria-selected', String(activeDrawerTab === 'passes'));
  if (heading) {
    heading.textContent = activeDrawerTab === 'saved' ? 'Saved Events' : 'My Registrations';
  }

  if (activeDrawerTab === 'saved') {
    const savedEvents = prefs.savedIds
      .map((id) => findEvent(id))
      .filter((e): e is CampusEvent => Boolean(e));

    if (savedEvents.length === 0) {
      body.innerHTML = `<div class="empty-state" style="padding:36px 18px;"><h3>No saved events yet</h3><p>Bookmark any event card to keep it handy in your browser.</p></div>`;
      return;
    }

    body.innerHTML = savedEvents
      .map(
        (ev) => `
        <div class="drawer-item">
          <div class="drawer-item-title">${escapeHtml(ev.title)}</div>
          <div class="drawer-item-meta">${escapeHtml(ev.collegeName)} · ${escapeHtml(ev.dateLabel)} · <span class="mono">${escapeHtml(formatInr(ev.feeInr))}</span></div>
          <div class="drawer-item-actions">
            <button type="button" class="btn btn-primary btn-sm" data-drawer-register="${escapeHtml(ev.id)}">${ev.feeInr === 0 ? 'Apply' : 'Register'}</button>
            <button type="button" class="btn btn-secondary btn-sm" data-drawer-view="${escapeHtml(ev.id)}">Details</button>
            <button type="button" class="btn btn-ghost btn-sm" data-drawer-unsave="${escapeHtml(ev.id)}">Remove</button>
          </div>
        </div>
      `
      )
      .join('');

    body.querySelectorAll<HTMLButtonElement>('[data-drawer-register]').forEach((b) =>
      b.addEventListener('click', () => {
        closeDrawer();
        openEventModal(b.dataset.drawerRegister!, 'register');
      })
    );
    body.querySelectorAll<HTMLButtonElement>('[data-drawer-view]').forEach((b) =>
      b.addEventListener('click', () => {
        closeDrawer();
        openEventModal(b.dataset.drawerView!, 'detail');
      })
    );
    body.querySelectorAll<HTMLButtonElement>('[data-drawer-unsave]').forEach((b) =>
      b.addEventListener('click', () => toggleSave(b.dataset.drawerUnsave!))
    );
    return;
  }

  // My Registrations tab
  if (!isFirebaseConfigured) {
    body.innerHTML = `<div class="notice notice-warm"><strong>Firebase setup required:</strong> Student registration records are disabled until <span class="mono">VITE_FIREBASE_*</span> environment variables are configured.</div>`;
    return;
  }
  if (!authSession) {
    body.innerHTML = `
      <div class="empty-state" style="padding:36px 18px;">
        <h3>Sign in to view your passes</h3>
        <p>Firestore Security Rules restrict registration records to the owning student account.</p>
        <button type="button" class="btn btn-primary btn-sm" id="drawerSignInBtn">Student Sign In</button>
      </div>
    `;
    document.getElementById('drawerSignInBtn')?.addEventListener('click', () => {
      closeDrawer();
      openAuthModal('student-signin');
    });
    return;
  }
  if (myRegsLoading) {
    body.innerHTML = `<div class="loading-state">Loading your registrations from Firestore…</div>`;
    return;
  }
  if (myRegistrations.length === 0) {
    body.innerHTML = `<div class="empty-state" style="padding:36px 18px;"><h3>No registrations yet</h3><p>Register for any published event to create a <span class="mono">CC-CHN</span> confirmation record under your account.</p></div>`;
    return;
  }

  body.innerHTML =
    `<div class="notice"><strong>Your Firestore records:</strong> Only visible to you (${escapeHtml(authSession.email)}) and verified admin accounts.</div>` +
    myRegistrations
      .map(
        (rec) => `
        <div class="drawer-item">
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
            <span class="mono" style="font-size:0.85rem;font-weight:600;color:var(--accent);">${escapeHtml(rec.confirmationId)}</span>
            <span class="mono" style="font-size:0.82rem;font-weight:600;">${escapeHtml(formatInr(rec.feeInr))}</span>
          </div>
          <div class="drawer-item-title">${escapeHtml(rec.eventTitle)}</div>
          <div class="drawer-item-meta">${escapeHtml(rec.studentName)} · ${escapeHtml(rec.studentCollege)}<br>${escapeHtml(rec.paymentStatus)} · ${escapeHtml(rec.dateLabel)}</div>
          <div class="drawer-item-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-view-receipt="${escapeHtml(rec.confirmationId)}">View Pass</button>
            <button type="button" class="btn btn-ghost btn-sm" data-copy-receipt="${escapeHtml(rec.confirmationId)}">Copy ID</button>
          </div>
        </div>
      `
      )
      .join('');

  body.querySelectorAll<HTMLButtonElement>('[data-view-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = myRegistrations.find((r) => r.confirmationId === btn.dataset.viewReceipt);
      if (!rec) return;
      closeDrawer();
      activeEventId = rec.eventId;
      latestConfirmation = rec;
      modalMode = 'confirmation';
      showModalBackdrop();
      renderModal();
    });
  });
  body.querySelectorAll<HTMLButtonElement>('[data-copy-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.copyReceipt!;
      navigator.clipboard?.writeText(id).catch(() => {});
      showToast(`Copied ${id}`);
    });
  });
}

/* ==========================================================================
   Event Wiring & Initialization
   ========================================================================== */
function wireEvents(): void {
  const mobileBtn = document.getElementById('mobileMenuBtn');
  const mobileNav = document.getElementById('mobileNav');
  mobileBtn?.addEventListener('click', () => {
    const isOpen = mobileNav?.classList.toggle('is-open') ?? false;
    mobileBtn.setAttribute('aria-expanded', String(isOpen));
  });
  document.querySelectorAll('[data-close-mobile]').forEach((el) => {
    el.addEventListener('click', () => {
      mobileNav?.classList.remove('is-open');
      mobileBtn?.setAttribute('aria-expanded', 'false');
    });
  });

  document.getElementById('openSetupInfoBtn')?.addEventListener('click', openSetupModal);

  const openHeaderAccount = () => {
    if (!isFirebaseConfigured) {
      openSetupModal();
      return;
    }
    openAuthModal('student-signin');
  };
  document.getElementById('headerAccountBtn')?.addEventListener('click', openHeaderAccount);
  document.getElementById('mobileAccountBtn')?.addEventListener('click', openHeaderAccount);

  document.getElementById('heroAuthBtn')?.addEventListener('click', () => {
    if (!isFirebaseConfigured) openSetupModal();
    else if (authSession?.isAdmin) document.getElementById('admin')?.scrollIntoView({ behavior: 'smooth' });
    else if (authSession) openDrawer('passes');
    else openAuthModal('student-signin');
  });

  document.querySelectorAll<HTMLElement>('[data-open-auth]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openAuthModal((btn.dataset.openAuth as AuthTab) || 'student-signin');
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      categoryFilter = btn.dataset.category as CategoryFilter;
      syncCategoryButtons();
      renderEventsGrid();
    });
  });

  document.getElementById('searchInput')?.addEventListener('input', (e) => {
    searchQuery = (e.target as HTMLInputElement).value;
    renderEventsGrid();
  });
  document.getElementById('collegeFilter')?.addEventListener('change', (e) => {
    collegeFilter = (e.target as HTMLSelectElement).value;
    renderCollegesGrid();
    renderEventsGrid();
  });
  document.getElementById('priceFilter')?.addEventListener('change', (e) => {
    priceFilter = (e.target as HTMLSelectElement).value as PriceFilter;
    renderEventsGrid();
  });
  document.getElementById('clearFiltersBtn')?.addEventListener('click', resetFilters);

  document.getElementById('eventsGrid')?.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target?.dataset.id) return;
    if (target.dataset.action === 'detail') openEventModal(target.dataset.id, 'detail');
    if (target.dataset.action === 'register') openEventModal(target.dataset.id, 'register');
    if (target.dataset.action === 'like') toggleLike(target.dataset.id);
    if (target.dataset.action === 'save') toggleSave(target.dataset.id);
  });

  document.getElementById('eventsGrid')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action="detail"]');
    if (!target?.dataset.id) return;
    e.preventDefault();
    openEventModal(target.dataset.id, 'detail');
  });

  document.getElementById('collegesGrid')?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-college-pick]');
    if (!btn?.dataset.collegePick) return;
    const picked = btn.dataset.collegePick;
    collegeFilter = collegeFilter === picked ? 'all' : picked;
    const select = document.getElementById('collegeFilter') as HTMLSelectElement | null;
    if (select) select.value = collegeFilter;
    renderCollegesGrid();
    renderEventsGrid();
    document.getElementById('events')?.scrollIntoView({ behavior: 'smooth' });
  });

  document.getElementById('modalCloseBtn')?.addEventListener('click', closeModal);
  document.getElementById('modalBackdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });

  document.addEventListener('click', (e) => {
    const trigger = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-open-drawer]');
    if (!trigger) return;
    openDrawer((trigger.dataset.openDrawer as DrawerTab) || 'saved');
  });
  document.querySelectorAll<HTMLButtonElement>('[data-drawer-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeDrawerTab = btn.dataset.drawerTab as DrawerTab;
      renderDrawerBody();
    });
  });
  document.getElementById('drawerCloseBtn')?.addEventListener('click', closeDrawer);
  document.getElementById('drawerBackdrop')?.addEventListener('click', closeDrawer);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!isModalHidden()) closeModal();
    if (!isDrawerHidden()) closeDrawer();
  });
}

function init(): void {
  populateCollegeSelect();
  updateStatsAndChrome();
  renderCollegesGrid();
  renderEventsGrid();
  renderAdminSection();
  wireEvents();

  subscribeAuthSession((session, ready) => {
    authSession = session;
    authReady = ready;
    updateStatsAndChrome();
    renderAdminSection();
    void refreshMyRegistrations();
    if (session?.isAdmin) {
      void refreshAdminData();
    } else {
      adminEvents = [];
      adminRegistrations = [];
    }
  });

  if (isFirebaseConfigured) {
    void refreshPublishedEvents();
  }
}

init();
