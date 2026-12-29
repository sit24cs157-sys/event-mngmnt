import { CHENNAI_COLLEGES, INITIAL_EVENTS, formatInr } from './data/events';
import { renderEditorialPosterSvg } from './posters';
import {
  generateUniqueConfirmationId,
  loadAppState,
  saveAppState,
  upsertCustomEvent,
} from './storage';
import type {
  AppState,
  CampusEvent,
  EventCategory,
  PaymentMethod,
  RegistrationRecord,
  UploadedFileMeta,
} from './types';

type CategoryFilter = 'All' | EventCategory | 'Saved';
type PriceFilter = 'all' | 'free' | 'paid';
type DrawerTab = 'saved' | 'passes';
type ModalMode = 'detail' | 'register' | 'checkout' | 'confirmation';

interface DraftRegistration {
  studentName: string;
  studentEmail: string;
  studentCollege: string;
  customCollege: string;
  paymentMethod: PaymentMethod;
  attachment: UploadedFileMeta | null;
}

const OTHER_COLLEGE_VALUE = '__other__';

const state: AppState = loadAppState();

let categoryFilter: CategoryFilter = 'All';
let collegeFilter = 'all';
let priceFilter: PriceFilter = 'all';
let searchQuery = '';

let activeEventId: string | null = null;
let modalMode: ModalMode = 'detail';
let latestConfirmation: RegistrationRecord | null = null;
let activeDrawerTab: DrawerTab = 'saved';
let hostAttachment: UploadedFileMeta | null = null;
let toastTimer: number | undefined;

let draftReg: DraftRegistration = createEmptyDraft();

function createEmptyDraft(): DraftRegistration {
  return {
    studentName: '',
    studentEmail: '',
    studentCollege: CHENNAI_COLLEGES[0].name,
    customCollege: '',
    paymentMethod: 'UPI',
    attachment: null,
  };
}

function getAllEvents(): CampusEvent[] {
  return [...state.customEvents, ...INITIAL_EVENTS];
}

function findEvent(id: string): CampusEvent | undefined {
  return getAllEvents().find((e) => e.id === id);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  }, 2600);
}

function renderEventMediaMarkup(event: CampusEvent, isDetail = false): string {
  if (event.imageUrl) {
    const cls = event.cropLeft ? 'crop-left' : '';
    const safeFallback = escapeHtml(`${event.collegeName} — ${event.title}`).replace(/'/g, '&#39;');
    return `
      <img
        src="${escapeHtml(event.imageUrl)}"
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

function updateStats(): void {
  const all = getAllEvents();
  const statEvents = document.getElementById('statEvents');
  const statSaved = document.getElementById('statSaved');
  const statPasses = document.getElementById('statPasses');

  if (statEvents) {
    statEvents.textContent = `${all.length} ${all.length === 1 ? 'Event' : 'Events'}`;
  }
  if (statSaved) {
    const savedCount = state.savedIds.filter((id) => Boolean(findEvent(id))).length;
    statSaved.textContent = `${savedCount} Saved`;
  }
  if (statPasses) {
    const p = state.registrations.length;
    statPasses.textContent = `${p} ${p === 1 ? 'Pass' : 'Passes'}`;
  }
}

function populateCollegeSelects(): void {
  const filterSelect = document.getElementById('collegeFilter') as HTMLSelectElement | null;
  const hostSelect = document.getElementById('hostCollege') as HTMLSelectElement | null;

  if (filterSelect) {
    const current = filterSelect.value || 'all';
    filterSelect.innerHTML =
      `<option value="all">All colleges (8)</option>` +
      CHENNAI_COLLEGES.map(
        (c) => `<option value="${c.id}">${escapeHtml(c.shortName)}</option>`
      ).join('');
    filterSelect.value = current;
  }

  if (hostSelect) {
    hostSelect.innerHTML = CHENNAI_COLLEGES.map(
      (c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`
    ).join('');
  }
}

function getFilteredEvents(): CampusEvent[] {
  const q = searchQuery.trim().toLowerCase();
  return getAllEvents().filter((event) => {
    if (categoryFilter === 'Saved') {
      if (!state.savedIds.includes(event.id)) return false;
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

function renderEventsGrid(): void {
  const grid = document.getElementById('eventsGrid');
  const countEl = document.getElementById('resultsCount');
  const clearBtn = document.getElementById('clearFiltersBtn') as HTMLButtonElement | null;
  if (!grid || !countEl) return;

  const filtered = getFilteredEvents();
  const hasFilters =
    categoryFilter !== 'All' ||
    collegeFilter !== 'all' ||
    priceFilter !== 'all' ||
    searchQuery.trim() !== '';

  if (clearBtn) {
    clearBtn.hidden = !hasFilters;
  }

  countEl.textContent =
    filtered.length === 1
      ? 'Showing 1 event'
      : `Showing ${filtered.length} events`;

  if (filtered.length === 0) {
    const emptyMsg =
      categoryFilter === 'Saved'
        ? 'Save any event with the bookmark button and it will appear here in your browser.'
        : 'Try switching categories, choosing all colleges, or clearing your search query.';
    grid.innerHTML = `
      <div class="empty-state">
        <h3>No matching events found</h3>
        <p>${escapeHtml(emptyMsg)}</p>
        <button type="button" class="btn btn-secondary btn-sm" id="emptyResetBtn">Show all events</button>
      </div>
    `;
    document.getElementById('emptyResetBtn')?.addEventListener('click', resetFilters);
    return;
  }

  grid.innerHTML = filtered
    .map((event) => {
      const isLiked = state.likedIds.includes(event.id);
      const isSaved = state.savedIds.includes(event.id);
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
                ${event.isUserSubmitted ? `<span aria-hidden="true">·</span><span>Local post</span>` : ''}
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
  const all = getAllEvents();

  container.innerHTML = CHENNAI_COLLEGES.map((college) => {
    const count = all.filter((e) => e.collegeId === college.id).length;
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
  const idx = state.likedIds.indexOf(eventId);
  if (idx >= 0) {
    state.likedIds.splice(idx, 1);
  } else {
    state.likedIds.push(eventId);
  }
  saveAppState(state);
  renderEventsGrid();
  if (activeEventId === eventId && modalMode === 'detail' && !isModalHidden()) {
    renderModal();
  }
}

function toggleSave(eventId: string): void {
  const idx = state.savedIds.indexOf(eventId);
  const event = findEvent(eventId);
  if (idx >= 0) {
    state.savedIds.splice(idx, 1);
    showToast(`Removed from Saved`);
  } else {
    state.savedIds.push(eventId);
    showToast(event ? `Saved "${event.title}" in browser` : 'Saved in browser');
  }
  saveAppState(state);
  updateStats();
  renderEventsGrid();
  if (!isDrawerHidden()) renderDrawerBody();
  if (activeEventId === eventId && modalMode === 'detail' && !isModalHidden()) {
    renderModal();
  }
}

/* ==========================================================================
   File Upload Widget with Local Preview (Images & Documents)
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
        <span class="upload-zone-sub">Click or drag an image or PDF (max 5 MB)</span>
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
        const loaded = await readFileAsMeta(file);
        onChange(loaded);
      } catch (err) {
        if (errEl) errEl.textContent = err instanceof Error ? err.message : 'Upload error.';
      }
    };

    input?.addEventListener('change', () => {
      void handleFile(input.files?.[0]);
    });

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
          ${
            meta.isImage
              ? `<img src="${escapeHtml(meta.dataUrl)}" alt="Local preview of ${escapeHtml(meta.name)}">`
              : docIcon()
          }
        </div>
        <div class="upload-preview-meta">
          <span class="upload-preview-name">${escapeHtml(meta.name)}</span>
          <span class="upload-preview-size">${escapeHtml(meta.sizeLabel)} · ${meta.isImage ? 'Image preview' : 'Document attached locally'}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="${containerId}-remove">Remove</button>
      </div>
      ${
        meta.isImage
          ? `<div class="upload-full-preview"><img src="${escapeHtml(meta.dataUrl)}" alt="Full local preview of ${escapeHtml(meta.name)}"></div>`
          : ''
      }
    `;

    document.getElementById(`${containerId}-remove`)?.addEventListener('click', () => {
      onChange(null);
    });
  }
}

/* ==========================================================================
   Modal: Event Detail, Registration, Simulated Checkout, Confirmation
   ========================================================================== */
function isModalHidden(): boolean {
  const el = document.getElementById('modalBackdrop');
  return !el || Boolean(el.hidden);
}

function openEventModal(eventId: string, mode: ModalMode = 'detail'): void {
  const event = findEvent(eventId);
  if (!event) return;
  activeEventId = eventId;
  modalMode = mode;
  if (mode === 'register') {
    latestConfirmation = null;
  }
  const backdrop = document.getElementById('modalBackdrop');
  if (!backdrop) return;
  backdrop.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => backdrop.classList.add('is-open'));
  renderModal();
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

function renderModal(): void {
  const titleEl = document.getElementById('modalTitle');
  const bodyEl = document.getElementById('modalBody');
  const footerEl = document.getElementById('modalFooter');
  if (!titleEl || !bodyEl || !footerEl || !activeEventId) return;

  const event = findEvent(activeEventId);
  if (!event) return;

  if (modalMode === 'detail') {
    const isLiked = state.likedIds.includes(event.id);
    const isSaved = state.savedIds.includes(event.id);
    titleEl.textContent = event.title;
    bodyEl.innerHTML = `
      <div class="detail-media">${renderEventMediaMarkup(event, true)}</div>
      <div class="detail-facts">
        <div>
          <div class="fact-label">Host College</div>
          <div class="fact-value">${escapeHtml(event.collegeName)}</div>
        </div>
        <div>
          <div class="fact-label">Category</div>
          <div class="fact-value">${escapeHtml(event.category)}</div>
        </div>
        <div>
          <div class="fact-label">Entry Fee</div>
          <div class="fact-value mono">${escapeHtml(formatInr(event.feeInr))}</div>
        </div>
        <div>
          <div class="fact-label">Date</div>
          <div class="fact-value">${escapeHtml(event.dateLabel)}</div>
        </div>
        <div>
          <div class="fact-label">Time</div>
          <div class="fact-value">${escapeHtml(event.timeLabel)}</div>
        </div>
        <div>
          <div class="fact-label">Availability</div>
          <div class="fact-value tabular">${event.seatsLeft} / ${event.capacity} seats</div>
        </div>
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
            .map(
              (item) => `
              <div class="agenda-item">
                <span class="agenda-time">${escapeHtml(item.time)}</span>
                <span>${escapeHtml(item.label)}</span>
              </div>
            `
            )
            .join('')}
        </div>
      </div>

      <div class="notice">
        <strong>Good to know:</strong> ${escapeHtml(event.requirements)}
      </div>

      ${
        event.attachmentName
          ? `
          <div class="upload-preview">
            <div class="upload-preview-thumb">
              ${
                event.attachmentDataUrl && event.attachmentDataUrl.startsWith('data:image/')
                  ? `<img src="${escapeHtml(event.attachmentDataUrl)}" alt="Attached poster preview">`
                  : docIcon()
              }
            </div>
            <div class="upload-preview-meta">
              <span class="upload-preview-name">${escapeHtml(event.attachmentName)}</span>
              <span class="upload-preview-size">${escapeHtml(event.attachmentSize || 'Attached file')} · Local event attachment</span>
            </div>
          </div>`
          : ''
      }
    `;

    footerEl.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm" id="modalLikeBtn">${isLiked ? 'Liked' : 'Like'}</button>
      <button type="button" class="btn btn-secondary btn-sm" id="modalSaveBtn">${isSaved ? 'Saved' : 'Save'}</button>
      <button type="button" class="btn btn-primary" id="modalStartRegBtn">
        ${event.feeInr === 0 ? 'Apply (Free · Simulated)' : `Register (${formatInr(event.feeInr)} · Demo)`}
      </button>
    `;

    document.getElementById('modalLikeBtn')?.addEventListener('click', () => toggleLike(event.id));
    document.getElementById('modalSaveBtn')?.addEventListener('click', () => toggleSave(event.id));
    document.getElementById('modalStartRegBtn')?.addEventListener('click', () => {
      modalMode = 'register';
      renderModal();
    });
    return;
  }

  if (modalMode === 'register') {
    const isPaid = event.feeInr > 0;
    titleEl.textContent = isPaid ? 'Register for Event' : 'Apply for Free Event';

    bodyEl.innerHTML = `
      <div class="step-rail" aria-label="Registration steps">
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

      <div class="form-grid" id="regFormWrap">
        <div class="field">
          <label class="field-label" for="regName">Student full name</label>
          <input class="input" id="regName" type="text" placeholder="e.g., Kavya Subramanian" value="${escapeHtml(draftReg.studentName)}" autocomplete="name">
          <span class="field-error" id="err-regName"></span>
        </div>

        <div class="field">
          <label class="field-label" for="regEmail">Email address</label>
          <input class="input" id="regEmail" type="email" placeholder="e.g., kavya@college.edu.in" value="${escapeHtml(draftReg.studentEmail)}" autocomplete="email">
          <span class="field-error" id="err-regEmail"></span>
        </div>

        <div class="field">
          <label class="field-label" for="regCollege">Your Chennai college</label>
          <select class="select" id="regCollege">
            ${CHENNAI_COLLEGES.map(
              (c) =>
                `<option value="${escapeHtml(c.name)}" ${draftReg.studentCollege === c.name ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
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
          <span class="field-label">Upload poster, sketch, or supporting document (optional)</span>
          <div id="regUploadArea"></div>
          <span class="field-hint">Preview stays local in your browser — never sent to a server.</span>
        </div>
      </div>

      <div class="notice notice-warm">
        <strong>Simulated registration only:</strong> Submitting generates a local <span class="mono">CC-CHN</span> preview ID inside your browser. It is not an official college admission or seat reservation.
      </div>
    `;

    footerEl.innerHTML = `
      <button type="button" class="btn btn-ghost" id="regBackBtn">Back to Details</button>
      <button type="button" class="btn btn-primary" id="regContinueBtn">
        ${isPaid ? `Continue to Demo Checkout (${formatInr(event.feeInr)})` : 'Generate CC-CHN Confirmation'}
      </button>
    `;

    const collegeSelect = document.getElementById('regCollege') as HTMLSelectElement | null;
    const customWrap = document.getElementById('customCollegeField');
    collegeSelect?.addEventListener('change', () => {
      draftReg.studentCollege = collegeSelect.value;
      if (customWrap) {
        customWrap.hidden = collegeSelect.value !== OTHER_COLLEGE_VALUE;
      }
    });

    const syncDraftInputs = () => {
      draftReg.studentName = (document.getElementById('regName') as HTMLInputElement | null)?.value ?? '';
      draftReg.studentEmail = (document.getElementById('regEmail') as HTMLInputElement | null)?.value ?? '';
      draftReg.studentCollege = (document.getElementById('regCollege') as HTMLSelectElement | null)?.value ?? CHENNAI_COLLEGES[0].name;
      draftReg.customCollege = (document.getElementById('regCustomCollege') as HTMLInputElement | null)?.value ?? '';
    };

    renderUploadControl(
      'regUploadArea',
      'regFileInput',
      draftReg.attachment,
      'Attach event poster, ID mockup, or PDF brief',
      (next) => {
        syncDraftInputs();
        draftReg.attachment = next;
        renderModal();
      }
    );

    document.getElementById('regBackBtn')?.addEventListener('click', () => {
      syncDraftInputs();
      modalMode = 'detail';
      renderModal();
    });

    document.getElementById('regContinueBtn')?.addEventListener('click', () => {
      syncDraftInputs();
      let valid = true;
      const nameErr = document.getElementById('err-regName');
      const emailErr = document.getElementById('err-regEmail');
      const customErr = document.getElementById('err-regCustomCollege');

      if (nameErr) nameErr.textContent = '';
      if (emailErr) emailErr.textContent = '';
      if (customErr) customErr.textContent = '';

      if (draftReg.studentName.trim().length < 2) {
        if (nameErr) nameErr.textContent = 'Please enter your full name.';
        valid = false;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draftReg.studentEmail.trim())) {
        if (emailErr) emailErr.textContent = 'Please enter a valid email address.';
        valid = false;
      }
      if (draftReg.studentCollege === OTHER_COLLEGE_VALUE && draftReg.customCollege.trim().length < 2) {
        if (customErr) customErr.textContent = 'Please enter your college name.';
        valid = false;
      }
      if (!valid) return;

      if (isPaid) {
        modalMode = 'checkout';
        renderModal();
      } else {
        completeRegistration(event);
      }
    });
    return;
  }

  if (modalMode === 'checkout') {
    const resolvedCollege =
      draftReg.studentCollege === OTHER_COLLEGE_VALUE
        ? draftReg.customCollege.trim()
        : draftReg.studentCollege;

    titleEl.textContent = 'Simulated Demo Checkout';
    bodyEl.innerHTML = `
      <div class="step-rail" aria-label="Checkout steps">
        <span class="is-done">1. Student Details</span>
        <span aria-hidden="true">/</span>
        <span class="is-current">2. Demo Checkout</span>
        <span aria-hidden="true">/</span>
        <span>3. CC-CHN Pass</span>
      </div>

      <div class="notice notice-warm">
        <strong>Simulated Payment — No Real Money Charged:</strong> Choose a demo payment option below to preview the checkout experience. Do <strong>not</strong> enter real card numbers, CVV codes, UPI PINs, or net banking passwords anywhere on this page.
      </div>

      <div class="checkout-summary">
        <div class="checkout-row">
          <span>Payer name</span>
          <strong>${escapeHtml(draftReg.studentName.trim())}</strong>
        </div>
        <div class="checkout-row">
          <span>Email</span>
          <span>${escapeHtml(draftReg.studentEmail.trim())}</span>
        </div>
        <div class="checkout-row">
          <span>College</span>
          <span>${escapeHtml(resolvedCollege)}</span>
        </div>
        <div class="checkout-row">
          <span>Event pass</span>
          <span>${escapeHtml(event.title)}</span>
        </div>
        <div class="checkout-row checkout-total">
          <span>Simulated fee (INR)</span>
          <span class="mono">${escapeHtml(formatInr(event.feeInr))}</span>
        </div>
        <div class="checkout-row" style="font-size:0.78rem;">
          <span>Platform convenience fee</span>
          <span class="mono">₹0 (Demo)</span>
        </div>
      </div>

      <div class="field">
        <span class="field-label">Select simulated payment method (no credentials collected)</span>
        <div class="pay-methods" role="radiogroup" aria-label="Simulated payment method">
          ${renderPayOption('UPI', 'UPI (Simulated)', 'Preview instant GPay / PhonePe / BHIM flow — no UPI ID required')}
          ${renderPayOption('Card', 'Debit / Credit Card (Simulated)', 'Preview RuPay, Visa, or Mastercard flow — no card number collected')}
          ${renderPayOption('Net Banking', 'Net Banking (Simulated)', 'Preview Indian bank portal redirect — no login credentials collected')}
        </div>
      </div>
    `;

    footerEl.innerHTML = `
      <button type="button" class="btn btn-ghost" id="checkoutBackBtn">Back</button>
      <button type="button" class="btn btn-warm" id="simulatePayBtn">
        Complete Simulated Payment (${escapeHtml(formatInr(event.feeInr))})
      </button>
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
      completeRegistration(event);
    });
    return;
  }

  if (modalMode === 'confirmation' && latestConfirmation) {
    const rec = latestConfirmation;
    titleEl.textContent = 'Registration Preview Created';
    bodyEl.innerHTML = `
      <div class="notice notice-success">
        <strong>Saved locally in your browser.</strong> This is a simulated registration confirmation for demo purposes — no real payment was charged and no seat has been reserved with ${escapeHtml(rec.collegeHosted)}.
      </div>

      <div class="ticket-card">
        <div class="ticket-top">
          <div>
            <div class="ticket-label">Registration Confirmation ID (Simulated)</div>
            <div class="ticket-id">${escapeHtml(rec.confirmationId)}</div>
          </div>
          <div style="text-align:right;">
            <div class="ticket-label">Fee Summary</div>
            <div class="mono" style="font-size:1rem;font-weight:600;">${escapeHtml(formatInr(rec.feeInr))}</div>
          </div>
        </div>

        <div class="ticket-body">
          <div class="ticket-full">
            <div class="fact-label">Event</div>
            <div class="fact-value" style="font-family:var(--font-display);font-size:1.1rem;color:var(--surface-deep);">${escapeHtml(rec.eventTitle)}</div>
          </div>
          <div>
            <div class="fact-label">Student Name</div>
            <div class="fact-value">${escapeHtml(rec.studentName)}</div>
          </div>
          <div>
            <div class="fact-label">Student College</div>
            <div class="fact-value">${escapeHtml(rec.studentCollege)}</div>
          </div>
          <div>
            <div class="fact-label">Email</div>
            <div class="fact-value" style="word-break:break-word;">${escapeHtml(rec.studentEmail)}</div>
          </div>
          <div>
            <div class="fact-label">Payment Status</div>
            <div class="fact-value">${escapeHtml(rec.paymentStatus)}${rec.paymentMethod ? ` · ${escapeHtml(rec.paymentMethod)}` : ''}</div>
          </div>
          <div class="ticket-divider"></div>
          <div>
            <div class="fact-label">Host Campus &amp; Date</div>
            <div class="fact-value">${escapeHtml(rec.collegeHosted)} · ${escapeHtml(rec.dateLabel)}</div>
          </div>
          <div>
            <div class="fact-label">Venue &amp; Time</div>
            <div class="fact-value">${escapeHtml(rec.venue)} · ${escapeHtml(rec.timeLabel)}</div>
          </div>
          ${
            rec.attachmentName
              ? `
              <div class="ticket-full">
                <div class="fact-label">Attached Local File</div>
                <div class="upload-preview" style="margin-top:6px;">
                  <div class="upload-preview-thumb" style="width:52px;height:52px;">
                    ${
                      rec.attachmentIsImage && rec.attachmentDataUrl
                        ? `<img src="${escapeHtml(rec.attachmentDataUrl)}" alt="Preview of ${escapeHtml(rec.attachmentName)}">`
                        : docIcon()
                    }
                  </div>
                  <div class="upload-preview-meta">
                    <span class="upload-preview-name">${escapeHtml(rec.attachmentName)}</span>
                    <span class="upload-preview-size">${escapeHtml(rec.attachmentSize || 'Local file')}</span>
                  </div>
                </div>
              </div>`
              : ''
          }
        </div>
      </div>
    `;

    footerEl.innerHTML = `
      <button type="button" class="btn btn-secondary" id="copyIdBtn">Copy Confirmation ID</button>
      <button type="button" class="btn btn-ghost" id="viewAllPassesBtn">Open My Passes</button>
      <button type="button" class="btn btn-primary" id="doneModalBtn">Done</button>
    `;

    document.getElementById('copyIdBtn')?.addEventListener('click', () => {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(rec.confirmationId)
          .then(() => showToast(`Copied ${rec.confirmationId}`))
          .catch(() => showToast(rec.confirmationId));
      } else {
        showToast(rec.confirmationId);
      }
    });

    document.getElementById('viewAllPassesBtn')?.addEventListener('click', () => {
      closeModal();
      openDrawer('passes');
    });

    document.getElementById('doneModalBtn')?.addEventListener('click', closeModal);
  }
}

function renderPayOption(method: PaymentMethod, title: string, subtitle: string): string {
  const checked = draftReg.paymentMethod === method;
  return `
    <button
      type="button"
      class="pay-option"
      role="radio"
      aria-checked="${checked}"
      data-pay-method="${method}"
    >
      <div>
        <div class="pay-option-title">${escapeHtml(title)}</div>
        <div class="pay-option-sub">${escapeHtml(subtitle)}</div>
      </div>
      <span class="pay-radio-dot" aria-hidden="true"></span>
    </button>
  `;
}

function completeRegistration(event: CampusEvent): void {
  const resolvedCollege =
    draftReg.studentCollege === OTHER_COLLEGE_VALUE
      ? draftReg.customCollege.trim()
      : draftReg.studentCollege;

  const confirmationId = generateUniqueConfirmationId(state.registrations);
  const record: RegistrationRecord = {
    confirmationId,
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
    paymentMethod: event.feeInr > 0 ? draftReg.paymentMethod : undefined,
    paymentStatus: event.feeInr > 0 ? 'Paid (Simulated)' : 'Free (Simulated)',
    createdAt: new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
    attachmentName: draftReg.attachment?.name,
    attachmentSize: draftReg.attachment?.sizeLabel,
    attachmentIsImage: draftReg.attachment?.isImage,
    attachmentDataUrl: draftReg.attachment?.dataUrl,
  };

  state.registrations.unshift(record);
  const savedCleanly = saveAppState(state);
  latestConfirmation = record;
  draftReg = createEmptyDraft();
  modalMode = 'confirmation';
  updateStats();
  renderModal();
  if (!isDrawerHidden()) renderDrawerBody();
  showToast(
    savedCleanly
      ? `Created simulated ID ${confirmationId}`
      : `Created ${confirmationId} (attachment skipped due to storage limit)`
  );
}

/* ==========================================================================
   Side Drawer: Saved Events & My Registrations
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
    const savedEvents = state.savedIds
      .map((id) => findEvent(id))
      .filter((e): e is CampusEvent => Boolean(e));

    if (savedEvents.length === 0) {
      body.innerHTML = `
        <div class="empty-state" style="padding:36px 18px;">
          <h3>No saved events yet</h3>
          <p>Tap the bookmark button on any Chennai campus event card to keep it here across visits.</p>
        </div>
      `;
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

    body.querySelectorAll<HTMLButtonElement>('[data-drawer-register]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.drawerRegister!;
        closeDrawer();
        openEventModal(id, 'register');
      });
    });
    body.querySelectorAll<HTMLButtonElement>('[data-drawer-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.drawerView!;
        closeDrawer();
        openEventModal(id, 'detail');
      });
    });
    body.querySelectorAll<HTMLButtonElement>('[data-drawer-unsave]').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggleSave(btn.dataset.drawerUnsave!);
      });
    });
  } else {
    if (state.registrations.length === 0) {
      body.innerHTML = `
        <div class="empty-state" style="padding:36px 18px;">
          <h3>No simulated passes yet</h3>
          <p>Register for any free or paid campus event to generate a local <span class="mono">CC-CHN</span> confirmation ID.</p>
        </div>
      `;
      return;
    }

    body.innerHTML =
      `<div class="notice"><strong>Browser-saved history:</strong> These <span class="mono">CC-CHN</span> passes are simulated locally and are not official college tickets.</div>` +
      state.registrations
        .map(
          (rec) => `
          <div class="drawer-item">
            <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
              <span class="mono" style="font-size:0.85rem;font-weight:600;color:var(--accent);">${escapeHtml(rec.confirmationId)}</span>
              <span class="mono" style="font-size:0.82rem;font-weight:600;">${escapeHtml(formatInr(rec.feeInr))}</span>
            </div>
            <div class="drawer-item-title">${escapeHtml(rec.eventTitle)}</div>
            <div class="drawer-item-meta">
              ${escapeHtml(rec.studentName)} · ${escapeHtml(rec.studentCollege)}<br>
              ${escapeHtml(rec.paymentStatus)}${rec.paymentMethod ? ` (${escapeHtml(rec.paymentMethod)})` : ''} · ${escapeHtml(rec.dateLabel)}
            </div>
            ${
              rec.attachmentName
                ? `<div class="drawer-item-meta">Attachment: ${escapeHtml(rec.attachmentName)}</div>`
                : ''
            }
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
        const id = btn.dataset.viewReceipt!;
        const rec = state.registrations.find((r) => r.confirmationId === id);
        if (!rec) return;
        closeDrawer();
        activeEventId = rec.eventId;
        latestConfirmation = rec;
        modalMode = 'confirmation';
        const backdrop = document.getElementById('modalBackdrop');
        if (backdrop) {
          backdrop.hidden = false;
          document.body.classList.add('modal-open');
          requestAnimationFrame(() => backdrop.classList.add('is-open'));
        }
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
}

/* ==========================================================================
   Host Event Form (Local Preview + Add to Live Events Board)
   ========================================================================== */
function setupHostEventForm(): void {
  const form = document.getElementById('hostEventForm') as HTMLFormElement | null;
  if (!form) return;

  const rerenderHostUpload = () => {
    renderUploadControl(
      'hostUploadArea',
      'hostFileInput',
      hostAttachment,
      'Upload event poster or brochure PDF',
      (next) => {
        hostAttachment = next;
        rerenderHostUpload();
      }
    );
  };
  rerenderHostUpload();

  document.getElementById('hostResetBtn')?.addEventListener('click', () => {
    hostAttachment = null;
    window.setTimeout(rerenderHostUpload, 0);
    const fb = document.getElementById('hostFeedback');
    if (fb) fb.innerHTML = '';
    ['err-hostTitle', 'err-hostDate', 'err-hostFee', 'err-hostVenue', 'err-hostSummary'].forEach(
      (id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
      }
    );
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const title = (document.getElementById('hostTitle') as HTMLInputElement).value.trim();
    const collegeId = (document.getElementById('hostCollege') as HTMLSelectElement).value;
    const category = (document.getElementById('hostCategory') as HTMLSelectElement).value as EventCategory;
    const isoDate = (document.getElementById('hostDate') as HTMLInputElement).value;
    const feeRaw = Number((document.getElementById('hostFee') as HTMLInputElement).value || '0');
    const venue = (document.getElementById('hostVenue') as HTMLInputElement).value.trim();
    const club = (document.getElementById('hostClub') as HTMLInputElement).value.trim() || 'Student Organizing Team';
    const summary = (document.getElementById('hostSummary') as HTMLTextAreaElement).value.trim();

    let valid = true;
    const setErr = (id: string, msg: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = msg;
      if (msg) valid = false;
    };

    setErr('err-hostTitle', title.length < 3 ? 'Enter an event title (at least 3 characters).' : '');
    setErr('err-hostDate', !isoDate ? 'Choose an event date.' : '');
    setErr('err-hostFee', Number.isNaN(feeRaw) || feeRaw < 0 || feeRaw > 5000 ? 'Enter a fee between ₹0 and ₹5,000.' : '');
    setErr('err-hostVenue', venue.length < 3 ? 'Enter a campus venue or block.' : '');
    setErr('err-hostSummary', summary.length < 10 ? 'Add a brief description (at least 10 characters).' : '');

    if (!valid) return;

    const college = CHENNAI_COLLEGES.find((c) => c.id === collegeId) ?? CHENNAI_COLLEGES[0];
    const feeInr = Math.round(feeRaw);
    const id = `evt-custom-${Date.now().toString(36)}`;

    const newEvent: CampusEvent = {
      id,
      title,
      collegeId: college.id,
      collegeName: college.name,
      category,
      dateLabel: formatIsoDateLabel(isoDate),
      timeLabel: '10:00 AM – 1:00 PM',
      isoDate,
      venue,
      feeInr,
      seatsLeft: 50,
      capacity: 50,
      club,
      summary,
      description: summary,
      agenda: [
        { time: '10:00 AM', label: 'Student check-in and introductions' },
        { time: '10:30 AM', label: 'Main session and interactive activities' },
        { time: '12:30 PM', label: 'Wrap-up and campus networking' },
      ],
      requirements: 'Local preview submission stored in your browser.',
      baseLikes: 1,
      imageUrl: hostAttachment?.isImage ? hostAttachment.dataUrl : undefined,
      posterTheme: hostAttachment?.isImage ? undefined : 'custom',
      attachmentName: hostAttachment?.name,
      attachmentSize: hostAttachment?.sizeLabel,
      attachmentDataUrl: hostAttachment?.dataUrl,
      isUserSubmitted: true,
    };

    const next = upsertCustomEvent(state, newEvent);
    state.customEvents = next.customEvents;
    saveAppState(state);

    form.reset();
    (document.getElementById('hostDate') as HTMLInputElement).value = '2027-03-06';
    (document.getElementById('hostFee') as HTMLInputElement).value = '0';
    hostAttachment = null;
    rerenderHostUpload();

    updateStats();
    renderCollegesGrid();
    renderEventsGrid();

    const fb = document.getElementById('hostFeedback');
    if (fb) {
      fb.innerHTML = `
        <div class="notice notice-success">
          <strong>Added to your local event board:</strong> “${escapeHtml(title)}” at ${escapeHtml(college.shortName)} is now visible in the events grid above.
        </div>
      `;
    }
    showToast(`Published "${title}" locally`);
  });
}

/* ==========================================================================
   Event Wiring & Initialization
   ========================================================================== */
function wireEvents(): void {
  // Mobile menu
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

  // Category segmented tabs
  document.querySelectorAll<HTMLButtonElement>('[data-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      categoryFilter = btn.dataset.category as CategoryFilter;
      syncCategoryButtons();
      renderEventsGrid();
    });
  });

  // Search & selects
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

  // Event grid delegation
  document.getElementById('eventsGrid')?.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    if (!id) return;

    if (action === 'detail') openEventModal(id, 'detail');
    if (action === 'register') openEventModal(id, 'register');
    if (action === 'like') toggleLike(id);
    if (action === 'save') toggleSave(id);
  });

  document.getElementById('eventsGrid')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action="detail"]');
    if (!target?.dataset.id) return;
    e.preventDefault();
    openEventModal(target.dataset.id, 'detail');
  });

  // Colleges directory quick-filter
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

  // Modal close handlers
  document.getElementById('modalCloseBtn')?.addEventListener('click', closeModal);
  document.getElementById('modalBackdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeModal();
  });

  // Drawer open/close/tab handlers
  document.querySelectorAll<HTMLElement>('[data-open-drawer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = (btn.dataset.openDrawer as DrawerTab) || 'saved';
      openDrawer(tab);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-drawer-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeDrawerTab = btn.dataset.drawerTab as DrawerTab;
      renderDrawerBody();
    });
  });

  document.getElementById('drawerCloseBtn')?.addEventListener('click', closeDrawer);
  document.getElementById('drawerBackdrop')?.addEventListener('click', closeDrawer);

  // Escape key closes overlays
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!isModalHidden()) closeModal();
    if (!isDrawerHidden()) closeDrawer();
  });

  // Clear local browser data
  document.getElementById('resetLocalDataBtn')?.addEventListener('click', () => {
    state.likedIds = [];
    state.savedIds = [];
    state.registrations = [];
    state.customEvents = [];
    saveAppState(state);
    resetFilters();
    updateStats();
    renderCollegesGrid();
    renderEventsGrid();
    if (!isDrawerHidden()) renderDrawerBody();
    showToast('Cleared all locally saved Campus Connect data');
  });
}

function init(): void {
  populateCollegeSelects();
  updateStats();
  renderCollegesGrid();
  renderEventsGrid();
  setupHostEventForm();
  wireEvents();
}

init();
