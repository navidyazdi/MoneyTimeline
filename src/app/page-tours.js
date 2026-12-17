  import { $, onAction } from './core.js';
  import { state } from './state.js';
  import { startTour } from './tour.js';
  import { isLocked } from './vault-ui.js';
  /* ---------- Show me around: the tour of the page you are on (sidebar; on a phone under More) ---------- */
  // page (state.tab) -> the tour that explains it. Income & costs and Overview reuse parts 1 and 2.
  // Income & costs, Purchases has its own (pageTourOf); the Month in review window has one too, started from the window
  const PAGE_TOURS = { overview: 'overview', months: 'months', bills: 'bills', dashboards: 'dashboards', plan: 'data', agenda: 'agenda', actuals: 'actuals', people: 'people', settings: 'settings', about: 'about' };
  // the tours that only exist for one page, in the order of the menu (the About page lists them)
  export const PAGE_TOUR_LIST = ['months', 'bills', 'dashboards', 'purchases', 'review', 'agenda', 'actuals', 'people', 'settings', 'about'];
  const TOURS_SEEN_KEY = 'money-timeline-tours-seen';
  function toursSeen() {
    try { const a = JSON.parse(localStorage.getItem(TOURS_SEEN_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  // a tour that was started (from the button, About, search or the demo banner) counts as taken or dismissed
  export function markTourSeen(id) {
    const a = toursSeen();
    if (!a.includes(id)) {
      a.push(id);
      try { localStorage.setItem(TOURS_SEEN_KEY, JSON.stringify(a)); } catch (e) { /* storage may be blocked: the mark then lasts until the page is closed */ }
    }
    updatePageTour();
  }
  // the tour of a page, if it has one (the More menu on a phone offers it too)
  export const pageTourOf = tab => (tab === 'plan' && state.kindTab === 'purchases' ? 'purchases' : PAGE_TOURS[tab] || '');
  // shows or hides Show me around for the open page, and marks it "new" when its tour was never started
  export function updatePageTour() {
    const b = $('#pageTourBtn'); if (!b) return;
    const id = pageTourOf(state.tab);
    const tourOpen = !!$('#tourBox') && !$('#tourBox').hidden;
    const isNew = !!id && !tourOpen && !isLocked() && !toursSeen().includes(id);
    b.hidden = !id || isLocked();
    b.classList.toggle('is-new', isNew);
    const more = $('#tabMore'); if (more) more.classList.toggle('has-new', isNew);   // on a phone it is under More
  }
  onAction('page-tour', () => { const id = pageTourOf(state.tab); if (id) startTour(id); });
  // the page title changes whenever the page does (and the lock hides the page): update the button then
  new MutationObserver(updatePageTour).observe($('#pageTitle'), { childList: true, characterData: true, subtree: true });
  new MutationObserver(updatePageTour).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('hashchange', updatePageTour);
  // Income & costs: Purchases has a tour of its own, so switching its sub-tabs changes the button too
  new MutationObserver(updatePageTour).observe($('#kindTabs'), { childList: true });
  // once every part has loaded: isLocked() comes from vault-ui.js, later in the page (calling it now stopped the app)
  queueMicrotask(updatePageTour);
