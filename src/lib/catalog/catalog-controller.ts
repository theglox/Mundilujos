// lib/catalog/catalog-controller.ts
import {
  matchesFilters,
  sortItems,
  paginate,
  type ActiveFilters,
  type CatalogItem,
  type SortMode,
} from "./catalog-filters";

export interface InitCatalogOptions {
  itemsPerPage?: number;
}

interface CatalogItemEl extends CatalogItem {
  el: HTMLElement;
}

export function initCatalog(options: InitCatalogOptions = {}): void {
  const itemsPerPage = options.itemsPerPage ?? 9;

  // ── Referencias al DOM ────────────────────────────────────────────────
  const grid = document.querySelector<HTMLElement>("[data-catalog-grid]");
  const itemEls = Array.from(document.querySelectorAll<HTMLElement>("[data-catalog-item]"));
  const countEl = document.querySelector<HTMLElement>("[data-catalog-count]");
  const emptyEl = document.querySelector<HTMLElement>("[data-catalog-empty]");
  const sortEl = document.querySelector<HTMLSelectElement>("[data-catalog-sort]");
  const chipsBar = document.getElementById("catalog-chips");
  const clearBtn = document.getElementById("catalog-clear-filters"); // opcional, puede no existir
  const prevBtn = document.getElementById("page-prev") as HTMLButtonElement | null;
  const nextBtn = document.getElementById("page-next") as HTMLButtonElement | null;
  const pageBtnsContainer = document.getElementById("page-buttons");
  const paginationEl = document.getElementById("catalog-pagination");

  // Si falta algún elemento esencial, no seguimos (evita errores en runtime
  // si este script se carga en una página sin catálogo)
  if (!grid || !countEl || !emptyEl || !sortEl || !chipsBar || !pageBtnsContainer || !paginationEl) {
    return;
  }

  // ── Mapear elementos del DOM a datos tipados una sola vez ───────────────
  const items: CatalogItemEl[] = itemEls.map((el) => ({
    el,
    index: Number(el.dataset.index),
    category: el.dataset.category ?? "",
    material: el.dataset.material ?? "",
    price: Number(el.dataset.price),
  }));

  let currentPage = 1;

  // ── Lectura de filtros activos desde los checkboxes ─────────────────────
  function getActiveFilters(): ActiveFilters {
    const result: ActiveFilters = {};
    document
      .querySelectorAll<HTMLInputElement>("input[data-filter-group]:checked")
      .forEach((cb) => {
        const group = cb.dataset.filterGroup as keyof ActiveFilters | undefined;
        const value = cb.dataset.filterValue;
        if (!group || !value) return;
        (result[group] ??= []).push(value);
      });
    return result;
  }

  // ── Chips de filtros activos ─────────────────────────────────────────────
  function renderChips(filters: ActiveFilters): void {
    chipsBar.innerHTML = "";
    let total = 0;

    (Object.entries(filters) as [keyof ActiveFilters, string[]][]).forEach(([group, values]) => {
      values.forEach((val) => {
        total++;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "filter-chip";
        btn.dataset.chipGroup = group;
        btn.dataset.chipValue = val;
        btn.innerHTML = `
          ${val}
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M1 1l8 8M9 1l-8 8"/>
          </svg>`;
        btn.addEventListener("click", () => {
          const cb = document.querySelector<HTMLInputElement>(
            `input[data-filter-group="${group}"][data-filter-value="${val}"]`
          );
          if (cb) {
            cb.checked = false;
            currentPage = 1;
            render();
          }
        });
        chipsBar.appendChild(btn);
      });
    });

    chipsBar.classList.toggle("hidden", total === 0);
    chipsBar.classList.toggle("flex", total > 0);
  }

  // ── Paginación ───────────────────────────────────────────────────────────
  function renderPagination(totalVisible: number): void {
    const pageCount = Math.ceil(totalVisible / itemsPerPage);

    paginationEl!.classList.toggle("hidden", pageCount <= 1);
    if (pageCount <= 1) return;

    currentPage = Math.min(currentPage, pageCount);

    pageBtnsContainer!.innerHTML = "";
    for (let i = 1; i <= pageCount; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = String(i);
      btn.className = "page-btn" + (i === currentPage ? " is-active" : "");
      btn.addEventListener("click", () => {
        currentPage = i;
        render();
      });
      pageBtnsContainer!.appendChild(btn);
    }

    if (prevBtn) prevBtn.disabled = currentPage === 1;
    if (nextBtn) nextBtn.disabled = currentPage === pageCount;
  }

  // ── Render principal ─────────────────────────────────────────────────────
  function render(): void {
    const filters = getActiveFilters();
    const sortMode = sortEl!.value as SortMode;

    let visible = items.filter((item) => matchesFilters(item, filters));
    visible = sortItems(visible, sortMode);

    const pageCount = Math.max(Math.ceil(visible.length / itemsPerPage), 1);
    currentPage = Math.min(currentPage, pageCount);

    const pageItems = paginate(visible, currentPage, itemsPerPage);
    const pageIds = new Set(pageItems.map((item) => item.el));

    // Mostrar solo los ítems de la página actual, en el orden correcto
    items.forEach((item) => {
      item.el.hidden = !pageIds.has(item.el);
    });
    pageItems.forEach((item) => grid!.appendChild(item.el));

    countEl!.textContent = String(visible.length);
    emptyEl!.classList.toggle("hidden", visible.length > 0);
    grid!.classList.toggle("hidden", visible.length === 0);

    renderChips(filters);
    renderPagination(visible.length);
  }

  // ── Eventos ──────────────────────────────────────────────────────────────
  document.querySelectorAll<HTMLInputElement>("input[data-filter-group]").forEach((cb) => {
    cb.addEventListener("change", () => {
      currentPage = 1;
      render();
    });
  });

  sortEl.addEventListener("change", () => {
    currentPage = 1;
    render();
  });

  clearBtn?.addEventListener("click", () => {
    document.querySelectorAll<HTMLInputElement>("input[data-filter-group]").forEach((cb) => {
      cb.checked = false;
    });
    currentPage = 1;
    render();
  });

  prevBtn?.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage--;
      render();
    }
  });

  nextBtn?.addEventListener("click", () => {
    currentPage++;
    render();
  });

  // Estado inicial
  render();
}