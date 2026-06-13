import { mountStatsPage, refreshStatsPage } from '../pages/statsPage.js';
import {
  drawer,
  drawerBackdrop,
  menuClose,
  menuToggle,
  navLinks,
  pages,
} from './dom.js';
import { setStatus } from './ui.js';

function openDrawer() {
  drawer?.classList.add('open');
  drawerBackdrop?.classList.add('show');
}

function closeDrawer() {
  drawer?.classList.remove('open');
  drawerBackdrop?.classList.remove('show');
}

export async function switchPage(page) {
  pages.forEach((p) => p.classList.remove('active'));

  const targetPage = document.getElementById(`page-${page}`);

  if (targetPage) {
    targetPage.classList.add('active');
  }

  if (page === 'stats') {
    mountStatsPage();
  }

  navLinks.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.page === page);
  });

  closeDrawer();

  if (page === 'stats') {
    await refreshStatsPage(setStatus);
  }
}

export function initNavigation() {
  menuToggle?.addEventListener('click', openDrawer);
  menuClose?.addEventListener('click', closeDrawer);
  drawerBackdrop?.addEventListener('click', closeDrawer);

  navLinks.forEach((btn) => {
    btn.addEventListener('click', async () => {
      await switchPage(btn.dataset.page);
    });
  });

  document.querySelectorAll('[data-page-jump]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await switchPage(btn.dataset.pageJump);
    });
  });
}