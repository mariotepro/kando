/* ── State ────────────────────────────────────────────────────────────────── */
let editMode = false;
let currentTaskId = null;
let currentTaskColumnId = null;
let modalOriginColumnId = null;
let currentParentTaskId = null;
let currentLabelId = null;
let pendingDeleteTaskId = null;
let columnSortable = null;
let dragState = null;
let dragPointerHandler = null;
let dragNestRafId = null;
let mobileTaskSwipeState = null;
let columnResizeState = null;
let boardTaskDragUnlockTimer = null;
let boardHorizontalSettleTimer = null;
let suppressTaskClickUntil = 0;
const taskSortables = [];
const QUICK_LABEL_PATTERN = /#([\w\-áéíóúüñÁÉÍÓÚÜÑ]+)/u;
const QUICK_LABEL_PATTERN_GLOBAL = /#([\w\-áéíóúüñÁÉÍÓÚÜÑ]+)/gu;
const DEFAULT_LABEL_COLOR = '#cba6f7';
const RECENT_LABEL_LIMIT = 4;
const LABEL_RESULTS_LIMIT = 12;
const PARENT_RESULTS_LIMIT = 10;
const PICKER_VIEWPORT_GAP = 12;
const PICKER_PANEL_OFFSET = 8;
const PICKER_MIN_WIDTH = 320;
const PICKER_MAX_WIDTH = 520;
const NEST_ENTER_X = 22;
const NEST_EXIT_X = 10;
const TOUCH_DRAG_DELAY_MS = 180;
const TOUCH_START_THRESHOLD = 6;
const TOUCH_FALLBACK_TOLERANCE = 8;
const SORTABLE_SCROLL_SENSITIVITY = 48;
const SORTABLE_SCROLL_SPEED = 12;
const MOBILE_BOARD_QUERY = '(max-width: 640px)';
const MOBILE_HEADER_COMPACT_SCROLL_PX = 12;
const MOBILE_HORIZONTAL_SCROLL_LOCK_PX = 8;
const MOBILE_VERTICAL_REORDER_PX = 30;
const MOBILE_VERTICAL_REORDER_AXIS_BIAS = 1.12;
const MOBILE_BOARD_SETTLE_LOCK_MS = 260;
const MOBILE_TASK_DRAG_UNLOCK_DELAY_MS = 240;
const MOBILE_TASK_SWIPE_X = 30;
const MOBILE_TASK_SWIPE_AXIS_BIAS = 1.3;
const COLUMN_WIDTH_MIN = 220;
const COLUMN_WIDTH_MAX = 640;
const COLUMN_WIDTH_STORAGE_KEY = 'kando_column_widths';
const SORT_DIRECTION_NONE = 'none';
const SORT_DIRECTION_ASC = 'asc';
const SORT_DIRECTION_DESC = 'desc';
const COLUMN_SORT_STORAGE_KEY = 'kando_column_sort_directions';
const SCROLL_STORAGE_KEY = 'kando_board_scroll';
const HISTORY_EVENT_CREATED = 'CREATED';
let boardSearchTerm = '';
let boardFilterLabelId = null;
let activeCpickerId = null;
let labelSuggestActiveIndex = -1;
let labelSuggestSourceInput = null;
let _labelSuggestEl = null;

/* ── Init ─────────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  initTaskSortables();
  bindTaskCardInteractions();
  bindModalPickers();
  syncBoardCentering();
  syncSortButtons();
  bindBoardFilters();
  bindMobileFilterToggle();
  bindMobileColumnScrollGate();
  bindProfileDropdown();
  bindBoardSwitcher();
  bindColumnCounts();
  applyStoredColumnWidths();
  document.querySelectorAll('.column-resize-handle').forEach(bindColumnResizeHandle);
  const restoredBoardScroll = restoreBoardScroll();
  focusInitialMobileColumn(restoredBoardScroll);
  initStaleDoneCollapse();
  startBoardSync();

  document.getElementById('btnCreateTask').addEventListener('click', openCreateModal);
  window.addEventListener('resize', syncBoardCentering);
  window.addEventListener('resize', syncOpenCpickerPosition);
  document.addEventListener('scroll', syncOpenCpickerPosition, true);

  document.querySelectorAll('.quick-add-input').forEach(bindQuickAddInput);
  document.querySelectorAll('.quick-add-card').forEach(bindQuickAddCard);
  bindModalAdoptArea();
  bindModalSubtaskAddInput();
  bindCreateLabelColorBtn();
  openEditColumnsIfRequested();
});

/* ── Land in edit-columns mode right after creating a board ──────────────── */
function openEditColumnsIfRequested() {
  const params = new URLSearchParams(location.search);
  if (params.get('editColumns') !== '1') {
    return;
  }
  params.delete('editColumns');
  const cleanQuery = params.toString();
  history.replaceState(null, '', cleanQuery ? `${location.pathname}?${cleanQuery}` : location.pathname);
  toggleEditMode();
}

function bindColumnCounts() {
  const board = document.getElementById('board');
  const sync = () => board.querySelectorAll('.column').forEach(col => {
    const count = String(col.querySelectorAll('.task-card:not(.task-card-subtask)').length);
    const header = col.querySelector('.column-header-main');
    if (header.dataset.count !== count) header.dataset.count = count;
  });
  sync();
  new MutationObserver(sync).observe(board, { childList: true, subtree: true });
}

function syncBoardCentering() {
  const wrapper = document.querySelector('.board-wrapper');
  const board = document.getElementById('board');
  if (!wrapper || !board) {
    return;
  }

  board.classList.toggle('board-centered', board.scrollWidth <= wrapper.clientWidth + 8);
}

/* ── Stale-done collapse ─────────────────────────────────────────────────── */
function initStaleDoneCollapse() {
  document.querySelectorAll('.column[data-col-done="true"]').forEach(col => {
    const staleCards = [...col.querySelectorAll('.task-card[data-done-stale="true"]')];
    if (!staleCards.length) {
      return;
    }
    staleCards.forEach(card => card.classList.add('task-stale-hidden'));
    col.querySelector('.task-list').appendChild(createSeeMoreBtn(staleCards.length));
  });
}

function createSeeMoreBtn(count) {
  const btn = document.createElement('button');
  btn.className = 'done-see-more-btn';
  btn.type = 'button';
  btn.textContent = count === 1 ? 'Ver más (1 tarea)' : `Ver más (${count} tareas)`;
  btn.addEventListener('click', () => {
    btn.closest('.task-list').querySelectorAll('.task-card.task-stale-hidden')
      .forEach(card => card.classList.remove('task-stale-hidden'));
    btn.remove();
  });
  return btn;
}

/* ── Drag-and-drop tasks ──────────────────────────────────────────────────── */
function initTaskSortables() {
  document.querySelectorAll('.task-list').forEach(list => {
    const sortable = Sortable.create(list, {
      group: 'tasks',
      draggable: '.task-card[data-task-id]',
      animation: 160,
      forceFallback: true,
      delay: TOUCH_DRAG_DELAY_MS,
      delayOnTouchOnly: true,
      touchStartThreshold: TOUCH_START_THRESHOLD,
      fallbackTolerance: TOUCH_FALLBACK_TOLERANCE,
      fallbackOnBody: true,
      scroll: true,
      scrollSensitivity: SORTABLE_SCROLL_SENSITIVITY,
      scrollSpeed: SORTABLE_SCROLL_SPEED,
      ghostClass: 'sortable-ghost',
      chosenClass: 'sortable-chosen',
      handle: '.task-card[data-task-id]',
      filter: '.task-add-subtask, .task-delete-btn, .subtask-complete-btn',
      preventOnFilter: false,
      onStart(evt) {
        clearMobileTaskSwipeState();
        dragState = buildDragState(evt.item);
        const startPoint = resolveStartPoint(evt, evt.item);
        dragState.startX = startPoint.x;
        dragState.startY = startPoint.y;
        setBoardTaskDragLock(window.matchMedia(MOBILE_BOARD_QUERY).matches);
        attachNestTracking(evt.item);
      },
      onMove(evt, originalEvent) {
        return allowTaskMove(originalEvent);
      },
      onEnd(evt) {
        detachNestTracking(evt.item);
        setBoardTaskDragLock(false, MOBILE_TASK_DRAG_UNLOCK_DELAY_MS);
        const taskId = parseInt(evt.item.dataset.taskId, 10);
        const targetColId = parseInt(evt.to.dataset.colId, 10);
        const nestParentId = dragState?.pendingParentTaskId ?? null;
        const detach = Boolean(dragState?.pendingDetach);

        applyDragDomState(evt, nestParentId, detach);

        const parentTaskId = evt.item.dataset.parentTaskId
          ? parseInt(evt.item.dataset.parentTaskId, 10)
          : null;
        const newPosition = getTaskIndex(evt.item);
        suppressTaskClickUntil = Date.now() + 220;

        const sourceColId = dragState?.sourceColId ?? targetColId;

        api('POST', `/api/tasks/${taskId}/move`, {
          targetColumnId: targetColId,
          newPosition,
          parentTaskId
        }).then(() => {
          clearColumnSortState(sourceColId);
          clearColumnSortState(targetColId);
        }).catch(async error => {
          await showAlertModal(await extractApiErrorMessage(error, 'No he podido mover la tarea.'));
          location.reload();
        }).finally(() => {
            clearTaskDropTargets();
            dragState = null;
          });
      }
    });
    taskSortables.push(sortable);
  });
}

function buildDragState(item) {
  return {
    childElements: getDirectSubtaskElements(item),
    hasVerticalReorderIntent: false,
    pendingDetach: false,
    pendingParentTaskId: null,
    sourceColId: parseInt(item.closest('.task-list').dataset.colId, 10),
    sourceParentTaskId: item.dataset.parentTaskId ? parseInt(item.dataset.parentTaskId, 10) : null,
    wasSubtask: Boolean(item.dataset.parentTaskId)
  };
}

function allowTaskMove(originalEvent) {
  if (!dragState || !window.matchMedia(MOBILE_BOARD_QUERY).matches) {
    return true;
  }

  const point = getPointerCoordinates(originalEvent);
  if (!point) {
    return true;
  }

  const deltaX = Math.abs(point.x - dragState.startX);
  const deltaY = Math.abs(point.y - dragState.startY);
  const horizontalIntent = deltaX >= NEST_EXIT_X && deltaX > deltaY;
  if (horizontalIntent || dragState.pendingParentTaskId != null || dragState.pendingDetach) {
    return false;
  }

  if (dragState.hasVerticalReorderIntent) {
    return true;
  }

  const verticalIntent = deltaY >= MOBILE_VERTICAL_REORDER_PX
    && deltaY > deltaX * MOBILE_VERTICAL_REORDER_AXIS_BIAS;
  dragState.hasVerticalReorderIntent = verticalIntent;
  return verticalIntent;
}

// Nesting is driven by the horizontal axis (Notion/outliner style): reordering stays vertical,
// and pushing the dragged card to the right turns it into a subtask of the card directly above.
// Tracked from real 'pointermove' events on the document rather than Sortable's own onMove:
// onMove only fires when Sortable is about to change the DOM order, so it can go quiet once the
// dragged card has settled into a slot — exactly when a user nudges right afterwards to nest it.
// 'pointermove' fires on every real pointer movement regardless (same event SortableJS itself
// listens to for forceFallback dragging, mouse or touch alike; native 'dragover' never fires
// once forceFallback is on, since Sortable stops using real HTML5 drag events for it).
function attachNestTracking(draggedItem) {
  let pendingPoint = null;

  const flush = () => {
    dragNestRafId = null;
    if (pendingPoint) {
      updateNestIntent(draggedItem, pendingPoint);
    }
  };

  // Pointermove can fire far more often than the display refreshes (some mice/trackpads report
  // well past 60Hz). Doing the DOM work (clearTaskDropTargets + the previousElementSibling walk)
  // synchronously on every single event competes with Sortable's own per-frame clone repositioning
  // for the same main-thread frame budget, which is what made the drag ghost visibly lag behind the
  // cursor. Coalescing to at most one update per animation frame keeps it in sync with rendering.
  dragPointerHandler = event => {
    const point = getPointerCoordinates(event);
    if (!point) return;
    pendingPoint = point;
    if (dragNestRafId == null) {
      dragNestRafId = requestAnimationFrame(flush);
    }
  };
  document.addEventListener('pointermove', dragPointerHandler, true);
  document.addEventListener('touchmove', dragPointerHandler, true);
}

function detachNestTracking(draggedItem) {
  if (dragNestRafId != null) {
    cancelAnimationFrame(dragNestRafId);
    dragNestRafId = null;
  }
  if (dragPointerHandler) {
    document.removeEventListener('pointermove', dragPointerHandler, true);
    document.removeEventListener('touchmove', dragPointerHandler, true);
    dragPointerHandler = null;
  }
  clearNestIntent(draggedItem);
}

function updateNestIntent(draggedItem, point) {
  if (!dragState) {
    return;
  }

  const activeIntent = dragState.pendingParentTaskId != null || dragState.pendingDetach;
  const threshold = activeIntent ? NEST_EXIT_X : NEST_ENTER_X;
  const deltaX = point.x - dragState.startX;
  const target = deltaX >= threshold ? resolveNestParent(draggedItem) : null;
  const detach = dragState.wasSubtask && deltaX <= -threshold;

  clearNestIntent(draggedItem);

  if (target) {
    dragState.pendingParentTaskId = target.parentId;
    dragState.pendingDetach = false;
    draggedItem.classList.add('task-card-nesting');
    target.rootCard.classList.add('task-card-drop-target');
    return;
  }

  if (detach) {
    dragState.pendingParentTaskId = null;
    dragState.pendingDetach = true;
    draggedItem.classList.add('task-card-detaching');
  } else {
    dragState.pendingParentTaskId = null;
    dragState.pendingDetach = false;
  }
}

function resolveNestParent(draggedItem) {
  return resolveNestParentForCard(draggedItem);
}

function isDraggedOwnChild(card) {
  return Boolean(dragState?.childElements.some(child => child.dataset.taskId === card.dataset.taskId));
}

function clearNestIntent(draggedItem) {
  clearTaskDropTargets();
  if (draggedItem) {
    draggedItem.classList.remove('task-card-nesting');
    draggedItem.classList.remove('task-card-detaching');
  } else {
    document.querySelectorAll('.task-card-nesting, .task-card-detaching').forEach(card => {
      card.classList.remove('task-card-nesting');
      card.classList.remove('task-card-detaching');
    });
  }
}

function getPointerCoordinates(pointerEvent) {
  if (!pointerEvent) {
    return null;
  }

  const source = pointerEvent.changedTouches?.[0]
    || pointerEvent.touches?.[0]
    || pointerEvent;

  if (typeof source.clientX !== 'number' || typeof source.clientY !== 'number') {
    return null;
  }

  return {
    x: source.clientX,
    y: source.clientY
  };
}

function resolveStartPoint(evt, item) {
  const point = getPointerCoordinates(evt?.originalEvent);
  if (point) {
    return point;
  }

  const rect = item.getBoundingClientRect();
  return {
    x: rect.left + (rect.width / 2),
    y: rect.top + (rect.height / 2)
  };
}

function resolveNestParentForCard(card) {
  let candidate = card.previousElementSibling;
  while (candidate
      && !(candidate.classList.contains('task-card') && candidate.dataset.taskId && !isDraggedOwnChild(candidate))) {
    candidate = candidate.previousElementSibling;
  }
  if (!candidate) {
    return null;
  }

  const parentId = candidate.dataset.parentTaskId
    ? parseInt(candidate.dataset.parentTaskId, 10)
    : parseInt(candidate.dataset.taskId, 10);
  if (parentId === parseInt(card.dataset.taskId, 10)) {
    return null;
  }

  const list = card.closest('.task-list');
  const rootCard = list.querySelector(`.task-card[data-task-id="${parentId}"]`);
  if (!rootCard) {
    return null;
  }

  // A subtask must always carry the same label as its parent (or none, matching a labelless
  // parent) — block the nest client-side rather than let the server 400 it after the fact.
  if (card.dataset.labelId !== rootCard.dataset.labelId) {
    return null;
  }

  return { parentId, rootCard };
}

function applyDragDomState(evt, parentTaskId, detach) {
  const card = evt.item;
  const targetList = evt.to;
  const targetColId = parseInt(targetList.dataset.colId, 10);

  if (parentTaskId) {
    const parentCard = targetList.querySelector(`.task-card[data-task-id="${parentTaskId}"]`);
    moveCardAfterSubtree(card, parentCard, targetList);
    setTaskAsSubtask(card, parentTaskId, targetColId);
    promoteDraggedChildrenToRoot();
    return;
  }

  if (detach) {
    setTaskAsRoot(card, targetColId);
    return;
  }

  if (shouldKeepExistingParent(card, targetList, targetColId)) {
    setTaskAsSubtask(card, dragState.sourceParentTaskId, targetColId);
    return;
  }

  setTaskAsRoot(card, targetColId);

  if (!dragState?.childElements.length) {
    return;
  }

  let anchor = card;
  dragState.childElements.forEach(child => {
    setTaskAsSubtask(child, parseInt(card.dataset.taskId, 10), targetColId);
    targetList.insertBefore(child, anchor.nextElementSibling);
    anchor = child;
  });
}

function moveCardAfterSubtree(card, parentCard, targetList) {
  if (!parentCard) {
    return;
  }

  let anchor = parentCard;
  let sibling = parentCard.nextElementSibling;
  while (sibling && sibling.dataset.parentTaskId === parentCard.dataset.taskId) {
    anchor = sibling;
    sibling = sibling.nextElementSibling;
  }

  targetList.insertBefore(card, anchor.nextElementSibling);
}

function promoteDraggedChildrenToRoot() {
  if (!dragState?.childElements.length) {
    return;
  }

  dragState.childElements.forEach(child => {
    const columnId = parseInt(child.dataset.columnId || dragState.sourceColId, 10);
    setTaskAsRoot(child, columnId);
  });
}

function shouldKeepExistingParent(card, targetList, targetColId) {
  if (!dragState?.wasSubtask || !dragState.sourceParentTaskId || targetColId !== dragState.sourceColId) {
    return false;
  }

  const previousCard = card.previousElementSibling;
  if (!previousCard || !previousCard.classList.contains('task-card') || !previousCard.dataset.taskId) {
    return false;
  }

  return previousCard.dataset.taskId === String(dragState.sourceParentTaskId)
    || previousCard.dataset.parentTaskId === String(dragState.sourceParentTaskId)
    || targetList.querySelector(`.task-card[data-task-id="${dragState.sourceParentTaskId}"]`) === previousCard;
}

function getDirectSubtaskElements(parentCard) {
  if (parentCard.dataset.parentTaskId) {
    return [];
  }

  const children = [];
  let sibling = parentCard.nextElementSibling;
  while (sibling && sibling.dataset.parentTaskId === parentCard.dataset.taskId) {
    children.push(sibling);
    sibling = sibling.nextElementSibling;
  }
  return children;
}

function getTaskIndex(card) {
  return [...card.parentElement.querySelectorAll('.task-card[data-task-id]')].indexOf(card);
}

function setTaskAsSubtask(card, parentTaskId, columnId) {
  card.dataset.parentTaskId = String(parentTaskId);
  card.dataset.columnId = String(columnId);
  card.classList.add('task-card-subtask');
  syncTaskCardPresentation(card);
}

function setTaskAsRoot(card, columnId) {
  card.dataset.parentTaskId = '';
  card.dataset.columnId = String(columnId);
  card.classList.remove('task-card-subtask');
  syncTaskCardPresentation(card);
}

function syncTaskCardPresentation(card) {
  syncTaskCardCompletedClass(card);
  syncTaskCompletionControl(card);
  syncTaskCardMeta(card);
  syncTaskAddSubtaskButton(card);
}

function syncTaskCardCompletedClass(card) {
  card.classList.toggle('task-card-completed', card.dataset.completed === 'true');
}

function syncTaskCompletionControl(card) {
  const main = card.querySelector('.task-main');
  if (!main) {
    return;
  }

  let button = main.querySelector('.subtask-complete-btn');
  if (!card.dataset.parentTaskId) {
    button?.remove();
    return;
  }

  if (!button) {
    button = document.createElement('button');
    button.className = 'subtask-complete-btn';
    button.type = 'button';
    button.title = 'Marcar subtarea como completada';
    button.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    bindSubtaskCompletionButton(button);
    main.insertBefore(button, main.firstChild);
  }

  button.dataset.taskId = card.dataset.taskId;
  applySubtaskCompletionVisual(button, card.dataset.completed === 'true');
}

function applySubtaskCompletionVisual(button, completed) {
  button.classList.toggle('is-checked', completed);
  button.setAttribute('aria-pressed', completed ? 'true' : 'false');
  button.title = completed ? 'Marcar subtarea como pendiente' : 'Marcar subtarea como completada';
  button.setAttribute('aria-label', button.title);
}

function syncTaskCardMeta(card) {
  const meta = card.querySelector('.task-meta');
  const dueDate = meta?.querySelector('.due-date') || null;
  const shouldShowLabel = !card.dataset.parentTaskId;
  const labelId = card.dataset.labelId ? parseInt(card.dataset.labelId, 10) : null;
  const label = labelId ? (window.KANDO.labels || []).find(item => item.id === labelId) : null;
  let labelChip = meta?.querySelector('.label-chip') || null;
  let nextMeta = meta;

  if (shouldShowLabel && label) {
    nextMeta = nextMeta || createTaskMetaContainer(card);
    if (!labelChip) {
      labelChip = document.createElement('span');
      labelChip.className = 'label-chip';
      if (dueDate) {
        nextMeta.insertBefore(labelChip, dueDate);
      } else {
        nextMeta.appendChild(labelChip);
      }
    }

    labelChip.textContent = label.name;
  } else if (labelChip) {
    labelChip.remove();
  }

  if (nextMeta && !nextMeta.querySelector('.label-chip') && !nextMeta.querySelector('.due-date')) {
    nextMeta.remove();
  }
}

function createTaskMetaContainer(card) {
  const meta = document.createElement('div');
  meta.className = 'task-meta';
  const referenceNode = card.querySelector('.task-add-subtask') || card.querySelector('.task-delete-btn');
  if (referenceNode) {
    card.insertBefore(meta, referenceNode);
  } else {
    card.appendChild(meta);
  }
  return meta;
}

function syncTaskAddSubtaskButton(card) {
  let button = card.querySelector('.task-add-subtask');
  if (card.dataset.parentTaskId) {
    button?.remove();
    return;
  }

  if (!button) {
    button = document.createElement('button');
    button.className = 'task-add-subtask';
    button.type = 'button';
    button.title = 'Crear subtarea';
    button.textContent = '+';
    bindAddSubtaskButton(button);
    card.insertBefore(button, card.querySelector('.task-delete-btn'));
  }

  button.dataset.taskId = card.dataset.taskId;
  button.dataset.columnId = card.dataset.columnId;
  if (card.dataset.labelId) {
    button.dataset.labelId = card.dataset.labelId;
  } else {
    delete button.dataset.labelId;
  }
}

function bindAddSubtaskButton(button) {
  if (button.dataset.boundAddSubtask === 'true') {
    return;
  }

  button.dataset.boundAddSubtask = 'true';
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (Date.now() < suppressTaskClickUntil) return;
    openInlineSubtaskComposer(event.currentTarget);
  });
}

function bindSubtaskCompletionButton(button) {
  if (button.dataset.boundSubtaskCompletion === 'true') {
    return;
  }

  button.dataset.boundSubtaskCompletion = 'true';
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (Date.now() < suppressTaskClickUntil) return;
    const taskId = parseInt(event.currentTarget.dataset.taskId, 10);
    const card = event.currentTarget.closest('.task-card');
    const nextCompleted = !(card?.dataset.completed === 'true');
    updateTaskCompletion(taskId, nextCompleted, { preserveModal: true }).catch(() => {});
  });
}

function clearTaskDropTargets() {
  document.querySelectorAll('.task-card-drop-target').forEach(card => {
    card.classList.remove('task-card-drop-target');
  });
}

/* ── Edit mode (column drag) ──────────────────────────────────────────────── */
function toggleEditMode() {
  editMode = !editMode;
  const menuBtn = document.getElementById('btnEditMode');
  if (menuBtn) menuBtn.style.display = editMode ? 'none' : '';
  const doneBtn = document.getElementById('btnEditModeDone');
  if (doneBtn) doneBtn.style.display = editMode ? 'inline-flex' : 'none';
  const resetWidthsBtn = document.getElementById('btnResetColumnWidths');
  if (resetWidthsBtn) resetWidthsBtn.style.display = editMode ? 'inline-flex' : 'none';

  document.querySelectorAll('.column-edit-actions').forEach(el => {
    el.style.display = editMode ? 'flex' : 'none';
  });
  document.getElementById('addColumnBtn').style.display = editMode ? 'flex' : 'none';

  document.getElementById('board')?.classList.toggle('board-edit-mode', editMode);

  if (editMode) {
    columnSortable = Sortable.create(document.getElementById('board'), {
      animation: 160,
      forceFallback: true,
      delay: TOUCH_DRAG_DELAY_MS,
      delayOnTouchOnly: true,
      touchStartThreshold: TOUCH_START_THRESHOLD,
      fallbackTolerance: TOUCH_FALLBACK_TOLERANCE,
      fallbackOnBody: true,
      scroll: true,
      scrollSensitivity: SORTABLE_SCROLL_SENSITIVITY,
      scrollSpeed: SORTABLE_SCROLL_SPEED,
      ghostClass: 'sortable-ghost',
      chosenClass: 'sortable-chosen',
      handle: '.column-header',
      filter: '.btn-icon, .add-column-btn',
      preventOnFilter: true,
      onEnd() {
        persistColumnOrder();
      }
    });
  } else if (columnSortable) {
    columnSortable.destroy();
    columnSortable = null;
  }
}

/* ── Column resize (edit mode) ───────────────────────────────────────────── */
function readColumnWidths() {
  try {
    return JSON.parse(localStorage.getItem(COLUMN_WIDTH_STORAGE_KEY)) || {};
  } catch (e) {
    return {};
  }
}

function setColumnWidth(column, width) {
  const clamped = Math.min(COLUMN_WIDTH_MAX, Math.max(COLUMN_WIDTH_MIN, width));
  column.style.width = `${clamped}px`;
  column.style.minWidth = `${clamped}px`;
  return clamped;
}

function applyStoredColumnWidths() {
  const widths = readColumnWidths();
  document.querySelectorAll('.column[data-col-id]').forEach(column => {
    const stored = widths[column.dataset.colId];
    if (stored) {
      setColumnWidth(column, stored);
    }
  });
}

function resetColumnWidths() {
  try {
    localStorage.removeItem(COLUMN_WIDTH_STORAGE_KEY);
  } catch (e) { /* ignore */ }

  document.querySelectorAll('.column[data-col-id]').forEach(column => {
    column.style.width = '';
    column.style.minWidth = '';
  });
  syncBoardCentering();
}

function bindColumnResizeHandle(handle) {
  if (handle.dataset.boundResize === 'true') {
    return;
  }

  handle.dataset.boundResize = 'true';
  handle.addEventListener('pointerdown', event => {
    if (!editMode || event.button !== 0) {
      return;
    }

    const column = handle.closest('.column[data-col-id]');
    if (!column) {
      return;
    }

    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    columnResizeState = {
      column,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: column.getBoundingClientRect().width
    };
    handle.classList.add('is-resizing');
    document.body.classList.add('column-resizing');
  });

  handle.addEventListener('pointermove', event => {
    if (!columnResizeState || columnResizeState.pointerId !== event.pointerId) {
      return;
    }

    const delta = event.clientX - columnResizeState.startX;
    setColumnWidth(columnResizeState.column, columnResizeState.startWidth + delta);
  });

  const endResize = event => {
    if (!columnResizeState || columnResizeState.pointerId !== event.pointerId) {
      return;
    }

    const { column } = columnResizeState;
    try {
      const widths = readColumnWidths();
      widths[column.dataset.colId] = Math.round(column.getBoundingClientRect().width);
      localStorage.setItem(COLUMN_WIDTH_STORAGE_KEY, JSON.stringify(widths));
    } catch (e) { /* ignore */ }

    handle.classList.remove('is-resizing');
    document.body.classList.remove('column-resizing');
    columnResizeState = null;
    syncBoardCentering();
  };

  handle.addEventListener('pointerup', endResize);
  handle.addEventListener('pointercancel', endResize);
}

function persistColumnOrder() {
  const ids = [...document.querySelectorAll('.column[data-col-id]')]
    .map(column => parseInt(column.dataset.colId, 10));
  api('POST', '/api/columns/reorder', ids);
}

/* ── Input modal helper ───────────────────────────────────────────────────── */
let _inputModalResolve = null;

function showInputModal(title, defaultValue = '') {
  document.getElementById('inputModalTitle').textContent = title;
  const field = document.getElementById('inputModalField');
  field.value = defaultValue;
  document.getElementById('inputModal').style.display = 'flex';
  setTimeout(() => { field.focus(); field.select(); }, 50);
  return new Promise(resolve => { _inputModalResolve = resolve; });
}

function confirmInputModal() {
  const val = document.getElementById('inputModalField').value.trim();
  closeInputModal(val || null);
}

function cancelInputModal() {
  closeInputModal(null);
}

function closeInputModal(value) {
  document.getElementById('inputModal').style.display = 'none';
  if (_inputModalResolve) { _inputModalResolve(value); _inputModalResolve = null; }
}

function inputModalOutsideClick(event) {
  if (event.target === document.getElementById('inputModal')) cancelInputModal();
}

/* ── Generic confirm modal helper ─────────────────────────────────────────── */
let _confirmModalResolve = null;

function showConfirmModal(title, message, confirmLabel = 'Eliminar') {
  document.getElementById('confirmModalTitle').textContent = title;
  document.getElementById('confirmModalCopy').textContent = message;
  const button = document.getElementById('confirmModalButton');
  button.textContent = confirmLabel;
  button.disabled = false;
  document.getElementById('confirmModal').style.display = 'flex';
  setTimeout(() => button.focus(), 50);
  return new Promise(resolve => { _confirmModalResolve = resolve; });
}

function confirmConfirmModal() {
  closeConfirmModal(true);
}

function cancelConfirmModal() {
  closeConfirmModal(false);
}

function closeConfirmModal(result) {
  document.getElementById('confirmModal').style.display = 'none';
  if (_confirmModalResolve) { _confirmModalResolve(result); _confirmModalResolve = null; }
}

function cancelConfirmModalOutside(event) {
  if (event.target === document.getElementById('confirmModal')) cancelConfirmModal();
}

/* ── Create-label-on-the-fly modal (quick-add hashtag with no close match) ──── */
let _createLabelModalResolve = null;

function showCreateLabelModal(tagName) {
  const nameInput = document.getElementById('createLabelNameInput');
  const colorBtn = document.getElementById('createLabelColorBtn');
  document.getElementById('createLabelModalCopy').textContent =
    `No hay ninguna etiqueta parecida a "#${tagName}". ¿Quieres crearla?`;
  nameInput.value = tagName;
  colorBtn.dataset.color = DEFAULT_LABEL_COLOR;
  colorBtn.style.background = DEFAULT_LABEL_COLOR;
  document.getElementById('createLabelModal').style.display = 'flex';
  setTimeout(() => { nameInput.focus(); nameInput.select(); }, 50);
  return new Promise(resolve => { _createLabelModalResolve = resolve; });
}

function bindCreateLabelColorBtn() {
  const colorBtn = document.getElementById('createLabelColorBtn');
  if (!colorBtn) return;
  colorBtn.addEventListener('click', () => {
    openBoardColorPicker(colorBtn, color => {
      colorBtn.style.background = color;
      colorBtn.dataset.color = color;
    });
  });
}

function confirmCreateLabelModal() {
  const name = document.getElementById('createLabelNameInput').value.trim();
  if (!name) {
    document.getElementById('createLabelNameInput').focus();
    return;
  }
  const color = document.getElementById('createLabelColorBtn').dataset.color || DEFAULT_LABEL_COLOR;
  closeCreateLabelModal({ name, color });
}

function cancelCreateLabelModal() {
  closeCreateLabelModal(null);
}

function closeCreateLabelModal(result) {
  closeBoardColorPickers();
  document.getElementById('createLabelModal').style.display = 'none';
  if (_createLabelModalResolve) { _createLabelModalResolve(result); _createLabelModalResolve = null; }
}

function cancelCreateLabelModalOutside(event) {
  if (event.target === document.getElementById('createLabelModal')) cancelCreateLabelModal();
}

/**
 * Prompts to create the label from a quick-add hashtag that had no close match, returning the
 * new label's id, or null if the user cancelled.
 */
function promptCreateMissingLabel(title, boardId) {
  const match = title.match(QUICK_LABEL_PATTERN);
  const tagName = match ? match[1] : '';
  return showCreateLabelModal(tagName).then(result => {
    if (!result) {
      return null;
    }
    return api('POST', '/api/labels', { name: result.name, color: result.color, boardId })
      .then(label => {
        window.KANDO.labels.push(label);
        return label.id;
      });
  });
}

/* ── Generic alert modal (replaces alert()) ──────────────────────────────── */
let _alertModalResolve = null;

function showAlertModal(message, title = 'Aviso') {
  document.getElementById('alertModalTitle').textContent = title;
  document.getElementById('alertModalCopy').textContent = message;
  document.getElementById('alertModal').style.display = 'flex';
  setTimeout(() => document.getElementById('alertModalButton').focus(), 50);
  return new Promise(resolve => { _alertModalResolve = resolve; });
}

function closeAlertModal() {
  document.getElementById('alertModal').style.display = 'none';
  if (_alertModalResolve) { _alertModalResolve(); _alertModalResolve = null; }
}

function closeAlertModalOutside(event) {
  if (event.target === document.getElementById('alertModal')) closeAlertModal();
}

document.addEventListener('keydown', e => {
  if (document.getElementById('inputModal').style.display !== 'none') {
    if (e.key === 'Enter') confirmInputModal();
    if (e.key === 'Escape') cancelInputModal();
  }

  const alertModal = document.getElementById('alertModal');
  if (alertModal && alertModal.style.display !== 'none' && (e.key === 'Enter' || e.key === 'Escape')) {
    closeAlertModal();
  }

  const confirmModal = document.getElementById('confirmModal');
  if (confirmModal && confirmModal.style.display !== 'none') {
    if (e.key === 'Enter') confirmConfirmModal();
    if (e.key === 'Escape') cancelConfirmModal();
  }

  const createLabelModal = document.getElementById('createLabelModal');
  if (createLabelModal && createLabelModal.style.display !== 'none') {
    if (e.key === 'Enter') confirmCreateLabelModal();
    if (e.key === 'Escape') cancelCreateLabelModal();
  }

  const deleteTaskModal = document.getElementById('deleteTaskModal');
  const deleteTaskModalOpen = deleteTaskModal && deleteTaskModal.style.display !== 'none';
  if (deleteTaskModalOpen && e.key === 'Escape') {
    closeDeleteTaskModal();
  }

  const taskModal = document.getElementById('taskModal');
  if (taskModal && taskModal.style.display !== 'none' && !deleteTaskModalOpen
    && e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.id !== 'modalSubtaskAddInput') {
    e.preventDefault();
    saveTask();
  }
});

/* ── Column operations ────────────────────────────────────────────────────── */
function addColumn() {
  showInputModal('Nombre de la columna').then(name => {
    if (!name) return;
    api('POST', '/api/columns', { name, boardId: window.KANDO.activeBoardId }).then(() => location.reload());
  });
}

/* ── Board switcher ───────────────────────────────────────────────────────── */
function bindBoardSwitcher() {
  const btn = document.getElementById('boardSwitcherBtn');
  const dropdown = document.getElementById('boardSwitcherDropdown');
  if (!btn || !dropdown) {
    return;
  }

  btn.addEventListener('click', e => {
    e.stopPropagation();
    const open = dropdown.style.display !== 'none';
    dropdown.style.display = open ? 'none' : 'block';
  });

  document.addEventListener('click', e => {
    if (!document.getElementById('boardMenuWrap')?.contains(e.target)) {
      dropdown.style.display = 'none';
    }
  });

  document.querySelectorAll('.board-switcher-rename').forEach(renameBtn => {
    renameBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const item = renameBtn.closest('.board-switcher-item');
      const currentName = item.querySelector('.board-switcher-item-link').textContent.trim();
      renameBoard(parseInt(renameBtn.dataset.boardId, 10), currentName, item);
    });
  });

  document.querySelectorAll('.board-switcher-delete').forEach(deleteBtn => {
    deleteBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const item = deleteBtn.closest('.board-switcher-item');
      deleteBoard(parseInt(deleteBtn.dataset.boardId, 10), item);
    });
  });
}

function createBoard() {
  showInputModal('Nombre del tablero').then(name => {
    if (!name) return;
    api('POST', '/api/boards', { name }).then(board => {
      location.href = `/board?boardId=${board.id}&editColumns=1`;
    });
  });
}

function renameBoard(id, currentName, item) {
  showInputModal('Nuevo nombre del tablero', currentName).then(name => {
    if (!name || name === currentName) return;
    api('PUT', `/api/boards/${id}`, { name }).then(board => {
      item.querySelector('.board-switcher-item-link').textContent = board.name;
      if (item.classList.contains('is-active')) {
        document.getElementById('boardSwitcherName').textContent = board.name;
      }
    });
  });
}

function deleteBoard(id, item) {
  showConfirmModal('Eliminar tablero', '¿Eliminar este tablero y todas sus columnas y tareas? No se puede deshacer.')
    .then(confirmed => {
      if (!confirmed) return;
      api('DELETE', `/api/boards/${id}`).then(() => {
        if (item.classList.contains('is-active')) {
          location.href = '/board';
          return;
        }
        item.remove();
      }).catch(() => location.reload());
    });
}

function renameColumn(btn) {
  const colId = btn.dataset.colId;
  const column = document.querySelector(`.column[data-col-id="${colId}"]`);
  const title = column.querySelector('.column-title');
  const current = title.textContent;
  showInputModal('Nuevo nombre', current).then(name => {
    if (!name || name === current) return;
    api('PUT', `/api/columns/${colId}`, { name }).then(() => {
      title.textContent = name;
    });
  });
}

function deleteColumn(btn) {
  const colId = btn.dataset.colId;
  showConfirmModal('Eliminar columna', '¿Eliminar esta columna y todas sus tareas? No se puede deshacer.')
    .then(confirmed => {
      if (!confirmed) return;
      api('DELETE', `/api/columns/${colId}`).then(() => {
        document.querySelector(`.column[data-col-id="${colId}"]`).remove();
      });
    });
}

function sortColumnByLabel(btn) {
  const colId = parseInt(btn.dataset.colId, 10);
  if (!colId || btn.disabled) {
    return;
  }

  const currentDirection = btn.dataset.sortDirection || SORT_DIRECTION_NONE;
  const nextDirection = currentDirection === SORT_DIRECTION_ASC ? SORT_DIRECTION_DESC : SORT_DIRECTION_ASC;
  btn.disabled = true;
  api('POST', `/api/columns/${colId}/sort-by-label?direction=${nextDirection}`)
    .then(() => {
      saveColumnSortDirection(colId, nextDirection);
      applyColumnSortButtonState(btn, nextDirection);
      location.reload();
    })
    .catch(async error => {
      btn.disabled = false;
      showAlertModal(await extractApiErrorMessage(error, 'No he podido ordenar la columna por etiqueta.'));
    });
}

function syncSortButtons() {
  document.querySelectorAll('.column-sort-btn[data-col-id]').forEach(button => {
    const colId = parseInt(button.dataset.colId, 10);
    applyColumnSortButtonState(button, loadColumnSortDirection(colId));
  });
}

function loadColumnSortDirection(columnId) {
  try {
    const directions = JSON.parse(localStorage.getItem(COLUMN_SORT_STORAGE_KEY) || '{}');
    return directions[columnId] || SORT_DIRECTION_NONE;
  } catch (_error) {
    return SORT_DIRECTION_NONE;
  }
}

function saveColumnSortDirection(columnId, direction) {
  try {
    const directions = JSON.parse(localStorage.getItem(COLUMN_SORT_STORAGE_KEY) || '{}');
    directions[columnId] = direction;
    localStorage.setItem(COLUMN_SORT_STORAGE_KEY, JSON.stringify(directions));
  } catch (_error) {
    // Ignore storage failures and keep the board usable.
  }
}

function applyColumnSortButtonState(button, direction) {
  const normalizedDirection = direction === SORT_DIRECTION_DESC ? SORT_DIRECTION_DESC
    : direction === SORT_DIRECTION_ASC ? SORT_DIRECTION_ASC
      : SORT_DIRECTION_NONE;
  const text = normalizedDirection === SORT_DIRECTION_DESC ? 'Z-A' : 'A-Z';
  const title = normalizedDirection === SORT_DIRECTION_DESC
    ? 'Ordenado por etiqueta Z-A. Pulsar para A-Z.'
    : normalizedDirection === SORT_DIRECTION_ASC
      ? 'Ordenado por etiqueta A-Z. Pulsar para Z-A.'
      : 'Ordenar por etiqueta A-Z.';

  button.dataset.sortDirection = normalizedDirection;
  button.classList.toggle('is-active', normalizedDirection !== SORT_DIRECTION_NONE);
  button.classList.toggle('is-desc', normalizedDirection === SORT_DIRECTION_DESC);
  button.querySelector('.column-sort-copy').textContent = text;
  button.title = title;
  button.setAttribute('aria-label', title);
}

/**
 * Turns off the sorted indicator for a column once something could have broken its order:
 * a manual drag reorder, a task moved in/out, or a new root task inserted at the top.
 */
function clearColumnSortState(columnId) {
  if (!columnId) {
    return;
  }
  saveColumnSortDirection(columnId, SORT_DIRECTION_NONE);
  const button = document.querySelector(`.column-sort-btn[data-col-id="${columnId}"]`);
  if (button) {
    applyColumnSortButtonState(button, SORT_DIRECTION_NONE);
  }
}

/* ── Board filters ────────────────────────────────────────────────────────── */
function bindBoardFilters() {
  const searchInput = document.getElementById('boardSearchInput');
  const searchClearButton = document.getElementById('boardSearchClearBtn');
  const filter = document.getElementById('boardLabelFilter');
  const filterButton = document.getElementById('boardLabelFilterBtn');
  const filterMenu = document.getElementById('boardLabelFilterMenu');
  const filterSearch = document.getElementById('boardLabelFilterSearch');
  if (!searchInput || !searchClearButton || !filter || !filterButton || !filterMenu || !filterSearch) {
    return;
  }

  searchInput.addEventListener('input', event => {
    boardSearchTerm = normalizeBoardFilterText(event.currentTarget.value);
    syncBoardSearchClearButton();
    applyBoardFilters();
  });

  searchClearButton.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    clearBoardSearchFilter();
  });

  filterButton.addEventListener('click', event => {
    if (event.target.closest('.board-filter-chip-remove')) {
      return;
    }
    event.stopPropagation();
    toggleBoardLabelFilterMenu();
  });

  filterButton.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeBoardLabelFilterMenu(true);
      return;
    }

    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'ArrowDown') {
      return;
    }

    event.preventDefault();
    toggleBoardLabelFilterMenu(true);
  });

  filterSearch.addEventListener('input', renderBoardLabelFilterOptions);
  filterSearch.addEventListener('keydown', event => {
    if (event.key !== 'Escape') {
      return;
    }

    event.preventDefault();
    closeBoardLabelFilterMenu(true);
    filterButton.focus();
  });

  filterMenu.addEventListener('click', event => event.stopPropagation());
  document.addEventListener('click', event => {
    if (!filter.contains(event.target)) {
      closeBoardLabelFilterMenu();
    }
  });

  syncBoardSearchClearButton();
  syncBoardLabelFilterText();
  renderBoardLabelFilterOptions();
  applyBoardFilters();
}

function bindMobileFilterToggle() {
  const navbar = document.querySelector('.navbar');
  const toggle = document.getElementById('boardMobileFilterToggle');
  if (!navbar || !toggle) {
    return;
  }

  const mobileQuery = window.matchMedia(MOBILE_BOARD_QUERY);
  const closeFilters = () => {
    navbar.classList.remove('mobile-filters-open');
    toggle.setAttribute('aria-expanded', 'false');
  };

  toggle.addEventListener('click', () => {
    const isOpen = navbar.classList.toggle('mobile-filters-open');
    toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });

  const handleBreakpointChange = event => {
    if (!event.matches) {
      closeFilters();
    }
  };

  if (typeof mobileQuery.addEventListener === 'function') {
    mobileQuery.addEventListener('change', handleBreakpointChange);
  } else if (typeof mobileQuery.addListener === 'function') {
    mobileQuery.addListener(handleBreakpointChange);
  }
}

function normalizeBoardFilterText(value) {
  return (value || '').trim().toLowerCase();
}

function toggleBoardLabelFilterMenu(forceOpen = null) {
  const filter = document.getElementById('boardLabelFilter');
  const menu = document.getElementById('boardLabelFilterMenu');
  const button = document.getElementById('boardLabelFilterBtn');
  const shouldOpen = forceOpen == null ? !filter?.classList.contains('is-open') : forceOpen;

  if (!filter || !menu || !button) {
    return;
  }

  filter.classList.toggle('is-open', shouldOpen);
  menu.style.display = shouldOpen ? 'block' : 'none';
  button.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
  if (!shouldOpen) {
    return;
  }

  renderBoardLabelFilterOptions();
  requestAnimationFrame(() => document.getElementById('boardLabelFilterSearch')?.focus());
}

function closeBoardLabelFilterMenu(restoreFocus = false) {
  const filter = document.getElementById('boardLabelFilter');
  const menu = document.getElementById('boardLabelFilterMenu');
  const button = document.getElementById('boardLabelFilterBtn');
  const search = document.getElementById('boardLabelFilterSearch');
  if (!filter || !menu || !button) {
    return;
  }

  filter.classList.remove('is-open');
  menu.style.display = 'none';
  button.setAttribute('aria-expanded', 'false');
  if (search) {
    search.value = '';
  }
  if (restoreFocus) {
    button.focus();
  }
}

function clearBoardSearchFilter() {
  const searchInput = document.getElementById('boardSearchInput');
  if (!searchInput) {
    return;
  }

  searchInput.value = '';
  boardSearchTerm = '';
  syncBoardSearchClearButton();
  applyBoardFilters();
  searchInput.focus();
}

function syncBoardSearchClearButton() {
  const searchInput = document.getElementById('boardSearchInput');
  const searchClearButton = document.getElementById('boardSearchClearBtn');
  if (!searchInput || !searchClearButton) {
    return;
  }

  searchClearButton.hidden = !searchInput.value.trim();
}

function renderBoardLabelFilterOptions() {
  const options = document.getElementById('boardLabelFilterOptions');
  const search = document.getElementById('boardLabelFilterSearch');
  if (!options || !search) {
    return;
  }

  const labels = [...(window.KANDO.labels || [])]
    .sort((first, second) => first.name.localeCompare(second.name, 'es', { sensitivity: 'base' }));
  const searchTerm = normalizeBoardFilterText(search.value);
  const matchingLabels = labels.filter(label => !searchTerm || label.name.toLowerCase().includes(searchTerm));

  options.innerHTML = '';
  options.appendChild(buildBoardLabelFilterOption(null));

  if (!matchingLabels.length) {
    const empty = document.createElement('div');
    empty.className = 'board-label-filter-empty';
    empty.textContent = 'No he encontrado etiquetas.';
    options.appendChild(empty);
    return;
  }

  matchingLabels.forEach(label => {
    options.appendChild(buildBoardLabelFilterOption(label));
  });
}

function buildBoardLabelFilterOption(label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'board-label-filter-option';
  button.setAttribute('role', 'option');

  const active = label == null ? boardFilterLabelId == null : boardFilterLabelId === label.id;
  button.classList.toggle('is-active', active);
  button.setAttribute('aria-selected', active ? 'true' : 'false');

  if (label) {
    const dot = document.createElement('span');
    dot.className = 'board-label-filter-option-dot';
    dot.style.background = label.color;
    button.appendChild(dot);
  }

  const text = document.createElement('span');
  text.textContent = label?.name || 'Todas las etiquetas';
  button.appendChild(text);

  button.addEventListener('click', () => {
    boardFilterLabelId = label?.id || null;
    syncBoardLabelFilterText();
    renderBoardLabelFilterOptions();
    applyBoardFilters();
    closeBoardLabelFilterMenu();
  });

  return button;
}

function syncBoardLabelFilterText() {
  const value = document.getElementById('boardLabelFilterValue');
  if (!value) {
    return;
  }

  const label = (window.KANDO.labels || []).find(item => item.id === boardFilterLabelId) || null;
  if (!label) {
    boardFilterLabelId = null;
  }
  value.innerHTML = '';

  if (!label) {
    const text = document.createElement('span');
    text.id = 'boardLabelFilterText';
    text.textContent = 'Etiqueta';
    value.appendChild(text);
    return;
  }

  const chip = document.createElement('span');
  chip.className = 'board-filter-chip';
  chip.style.background = `${label.color}22`;
  chip.style.color = label.color;
  chip.style.borderColor = `${label.color}40`;

  const chipLabel = document.createElement('span');
  chipLabel.className = 'board-filter-chip-label';
  chipLabel.textContent = label.name;

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'board-filter-chip-remove';
  remove.title = 'Quitar filtro de etiqueta';
  remove.setAttribute('aria-label', 'Quitar filtro de etiqueta');
  remove.textContent = '×';
  remove.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    clearBoardLabelFilter();
  });

  chip.append(chipLabel, remove);
  value.appendChild(chip);
}

function clearBoardLabelFilter() {
  boardFilterLabelId = null;
  syncBoardLabelFilterText();
  renderBoardLabelFilterOptions();
  applyBoardFilters();
  closeBoardLabelFilterMenu();
}

function applyBoardFilters() {
  document.querySelectorAll('.task-list').forEach(list => {
    const cards = [...list.querySelectorAll('.task-card[data-task-id]')];
    const rootCards = cards.filter(card => !card.dataset.parentTaskId);

    rootCards.forEach(rootCard => {
      const blockCards = [rootCard, ...getDirectSubtaskElements(rootCard)];
      const matchesTitle = !boardSearchTerm || blockCards.some(card => {
        const title = card.querySelector('.task-title')?.textContent || '';
        return title.toLowerCase().includes(boardSearchTerm);
      });
      const matchesLabel = !boardFilterLabelId || blockCards.some(card => {
        return card.dataset.labelId === String(boardFilterLabelId);
      });
      const isVisible = matchesTitle && matchesLabel;

      blockCards.forEach(card => {
        card.style.display = isVisible ? '' : 'none';
      });
    });

    list.querySelectorAll('.quick-add-card[data-parent-task-id]').forEach(draft => {
      const parentCard = list.querySelector(`.task-card[data-task-id="${draft.dataset.parentTaskId}"]`);
      draft.style.display = parentCard?.style.display === 'none' ? 'none' : '';
    });
  });

  const filtering = Boolean(boardSearchTerm || boardFilterLabelId);
  const anyVisible = [...document.querySelectorAll('.task-card[data-task-id]')]
    .some(card => card.style.display !== 'none');
  document.getElementById('boardNoResults').hidden = !filtering || anyVisible;

  syncBoardCentering();
}

function clearBoardFilters() {
  const search = document.getElementById('boardSearchInput');
  search.value = '';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#boardLabelFilter .board-filter-chip-remove')?.click();
}

/* ── Quick add ────────────────────────────────────────────────────────────── */
function bindQuickAddInput(input) {
  if (!input || input.dataset.quickBound === 'true') {
    return;
  }

  input.dataset.quickBound = 'true';

  input.addEventListener('input', () => {
    clearQuickAddState(input);
    showLabelSuggest(input);
  });

  input.addEventListener('keydown', event => {
    if (isLabelSuggestOpen()) {
      if (event.key === 'ArrowDown') { event.preventDefault(); navigateLabelSuggest(1); return; }
      if (event.key === 'ArrowUp')   { event.preventDefault(); navigateLabelSuggest(-1); return; }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const active = getLabelSuggestPopup().querySelector('.label-suggest-item.is-active');
        if (active) { event.preventDefault(); applyLabelSuggestion(input, active.dataset.labelName); return; }
        if (event.key === 'Tab') {
          const first = getLabelSuggestPopup().querySelector('.label-suggest-item');
          if (first) { event.preventDefault(); applyLabelSuggestion(input, first.dataset.labelName); return; }
        }
      }
      if (event.key === 'Escape') { event.preventDefault(); hideLabelSuggest(); return; }
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      submitQuickAddInput(input);
      return;
    }

    if (event.key === 'Escape' && isInlineSubtaskInput(input)) {
      event.preventDefault();
      removeInlineSubtaskDraft(input.closest('.quick-add-card'));
    }
  });

  input.addEventListener('blur', () => {
    setTimeout(hideLabelSuggest, 140);
    if (isInlineSubtaskInput(input)) {
      window.setTimeout(() => cleanupInlineSubtaskDraft(input), 0);
    }
  });
}

function bindQuickAddCard(card) {
  if (!card || card.dataset.quickCardBound === 'true') {
    return;
  }

  card.dataset.quickCardBound = 'true';
  card.addEventListener('click', event => {
    if (event.target.closest('.quick-add-input')) {
      return;
    }
    card.querySelector('.quick-add-input')?.focus();
  });
}

function submitQuickAddInput(input) {
  if (isInlineSubtaskInput(input)) {
    quickAddSubtaskFromInput(input);
    return;
  }

  quickAddFromInput(input);
}

function isInlineSubtaskInput(input) {
  return Boolean(input?.closest('.quick-add-card')?.dataset.parentTaskId);
}

function normalizeQuickAddTitle(title) {
  return title.replace(QUICK_LABEL_PATTERN_GLOBAL, '').replace(/\s{2,}/g, ' ').trim();
}

function quickAddFromInput(input) {
  const title = input.value.trim();
  if (!title) {
    clearQuickAddState(input);
    return;
  }

  const validation = validateQuickAddTitle(title);
  if (!validation.valid) {
    setQuickAddState(input, validation.message);
    return;
  }

  const colId = parseInt(input.dataset.colId, 10);
  clearQuickAddState(input);
  submitQuickAddTask(input, title, colId, null);
}

function submitQuickAddTask(input, title, colId, labelId) {
  const body = { title, columnId: colId };
  if (labelId) {
    body.labelId = labelId;
  }

  const pending = insertPendingTaskCard(input, title);
  input.value = '';
  hideLabelSuggest();

  api('POST', '/api/tasks/quick', body)
    .then(task => {
      pending?.remove();
      insertNewTaskCard(task, colId);
      clearColumnSortState(colId);
    })
    .catch(async error => {
      pending?.remove();
      if (!labelId && error.status === 404 && QUICK_LABEL_PATTERN.test(title)) {
        const newLabelId = await promptCreateMissingLabel(title, window.KANDO.activeBoardId);
        if (newLabelId) {
          submitQuickAddTask(input, title, colId, newLabelId);
          return;
        }
      }
      if (!input.value) {
        input.value = title;
      }
      setQuickAddState(input, await extractApiErrorMessage(error, 'No he podido crear la tarea.'));
    });
}

// Placeholder shown while the POST is in flight. No data-task-id: it cannot be dragged, opened or deleted.
function insertPendingTaskCard(input, title) {
  const anchor = input.closest('.quick-add-card');
  if (!anchor) {
    return null;
  }

  const card = document.createElement('div');
  card.className = 'task-card task-card-pending';
  const text = document.createElement('span');
  text.className = 'task-title';
  text.textContent = normalizeQuickAddTitle(title);
  card.appendChild(text);

  const typed = title.match(QUICK_LABEL_PATTERN)?.[1]?.toLowerCase();
  const label = (window.KANDO.labels || []).find(item => item.name.toLowerCase() === typed);
  if (label) {
    card.style.setProperty('--stripe', label.color);
  }

  if (anchor.dataset.parentTaskId) {
    card.classList.add('task-card-subtask');
    anchor.before(card);
  } else {
    anchor.after(card);
  }
  return card;
}

function insertNewTaskCard(task, colId) {
  const list = document.querySelector(`.task-list[data-col-id="${colId}"]`);
  if (!list) {
    return;
  }

  const card = buildTaskCardElement(task);
  const quickAddCard = list.querySelector('.quick-add-card');
  quickAddCard ? quickAddCard.after(card) : list.prepend(card);

  bindTaskCardInteractions();
  card.classList.add('task-card-new');
  card.addEventListener('animationend', () => card.classList.remove('task-card-new'), { once: true });
}

function buildTaskCardElement(task) {
  const card = document.createElement('div');
  card.className = task.parentTaskId ? 'task-card task-card-subtask' : 'task-card';
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.dataset.taskId = task.id;
  card.dataset.columnId = task.columnId;
  if (task.parentTaskId) card.dataset.parentTaskId = task.parentTaskId;
  if (task.primaryLabel) card.dataset.labelId = task.primaryLabel.id;
  card.dataset.completed = String(Boolean(task.completed));
  if (task.accentColor) card.style.setProperty('--stripe', task.accentColor);

  const main = document.createElement('div');
  main.className = 'task-main';
  const title = document.createElement('span');
  title.className = 'task-title';
  title.textContent = task.title;
  main.appendChild(title);
  card.appendChild(main);

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'task-delete-btn';
  deleteBtn.type = 'button';
  deleteBtn.title = 'Eliminar tarea';
  deleteBtn.dataset.taskId = task.id;
  deleteBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1.5 14a2 2 0 0 1-2 1.5H8.5a2 2 0 0 1-2-1.5L5 6"/><path d="M10 11v5M14 11v5"/></svg>';
  card.appendChild(deleteBtn);

  return card;
}

function validateQuickAddTitle(title) {
  const plainTitle = normalizeQuickAddTitle(title);
  if (!plainTitle) {
    return {
      valid: false,
      message: 'Escribe un título además de la etiqueta.'
    };
  }

  return { valid: true };
}

function quickAddSubtaskFromInput(input) {
  const card = input.closest('.quick-add-card');
  if (!card) {
    return;
  }

  const title = input.value.trim();
  const normalizedTitle = normalizeQuickAddTitle(title);
  const columnId = parseInt(card?.dataset.colId || 0, 10);
  const parentTaskId = parseInt(card?.dataset.parentTaskId || 0, 10);
  const labelId = card?.dataset.labelId ? parseInt(card.dataset.labelId, 10) : null;

  if (!title) {
    removeInlineSubtaskDraft(card);
    return;
  }

  if (!normalizedTitle) {
    setQuickAddState(input, 'Escribe un título para la subtarea.');
    return;
  }

  if (!labelId && !QUICK_LABEL_PATTERN.test(title)) {
    setQuickAddState(input, 'Añade una #etiqueta o crea la subtarea desde una tarea con etiqueta.');
    return;
  }

  clearQuickAddState(input);
  submitQuickAddSubtask(input, title, normalizedTitle, columnId, parentTaskId, labelId);
}

function submitQuickAddSubtask(input, title, normalizedTitle, columnId, parentTaskId, labelId) {
  const pending = insertPendingTaskCard(input, title);
  input.value = '';
  input.focus();

  api('POST', '/api/tasks/quick', { title, columnId, labelId })
    .then(task => api('PUT', `/api/tasks/${task.id}`, {
      title: normalizedTitle,
      notes: null,
      dueDate: null,
      labelId,
      columnId,
      parentTaskId
    }))
    .then(task => {
      pending?.remove();
      insertNewSubtaskCard(task, parentTaskId);
    })
    .catch(async error => {
      pending?.remove();
      if (!labelId && error.status === 404) {
        const newLabelId = await promptCreateMissingLabel(title, window.KANDO.activeBoardId);
        if (newLabelId) {
          submitQuickAddSubtask(input, title, normalizedTitle, columnId, parentTaskId, newLabelId);
          return;
        }
      }
      if (!input.value) {
        input.value = title;
      }
      setQuickAddState(input, await extractApiErrorMessage(error, 'No he podido crear la subtarea.'));
    });
}

function openInlineSubtaskComposer(button) {
  const parentTaskId = parseInt(button.dataset.taskId, 10);
  const existingDraft = document.querySelector(`.quick-add-card[data-parent-task-id="${parentTaskId}"]`);
  if (existingDraft) {
    existingDraft.querySelector('.quick-add-input')?.focus();
    return;
  }

  closeInlineSubtaskDrafts(parentTaskId);

  const draft = buildInlineSubtaskDraft(button);
  const parentCard = button.closest('.task-card');
  if (!parentCard) {
    return;
  }

  insertInlineSubtaskDraft(parentCard, draft);
  bindQuickAddCard(draft);
  bindQuickAddInput(draft.querySelector('.quick-add-input'));
  requestAnimationFrame(() => draft.querySelector('.quick-add-input')?.focus());
}

function buildInlineSubtaskDraft(button) {
  const draft = document.createElement('div');
  draft.className = 'quick-add-card quick-add-card-subtask';
  draft.dataset.colId = button.dataset.columnId;
  draft.dataset.parentTaskId = button.dataset.taskId;
  if (button.dataset.labelId) {
    draft.dataset.labelId = button.dataset.labelId;
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'quick-add-input';
  input.placeholder = 'Nueva subtarea';
  input.autocomplete = 'off';

  const feedback = document.createElement('span');
  feedback.className = 'quick-add-feedback';
  feedback.setAttribute('aria-live', 'polite');

  draft.append(input, feedback);
  return draft;
}

function insertInlineSubtaskDraft(parentCard, draft) {
  const list = parentCard.closest('.task-list');
  if (!list) {
    return;
  }

  let anchor = parentCard;
  let sibling = parentCard.nextElementSibling;
  while (sibling && sibling.dataset.parentTaskId === parentCard.dataset.taskId) {
    anchor = sibling;
    sibling = sibling.nextElementSibling;
  }

  list.insertBefore(draft, anchor.nextElementSibling);
}

function closeInlineSubtaskDrafts(exceptParentTaskId = null) {
  document.querySelectorAll('.quick-add-card[data-parent-task-id]').forEach(draft => {
    if (exceptParentTaskId && draft.dataset.parentTaskId === String(exceptParentTaskId)) {
      return;
    }
    draft.remove();
  });
}

function removeInlineSubtaskDraft(draft) {
  if (!draft?.dataset.parentTaskId) {
    return;
  }
  draft.remove();
}

function cleanupInlineSubtaskDraft(input) {
  const draft = input?.closest('.quick-add-card');
  if (!draft || !draft.dataset.parentTaskId) {
    return;
  }
  if (draft.contains(document.activeElement) || input.value.trim()) {
    return;
  }
  removeInlineSubtaskDraft(draft);
}

function setQuickAddState(input, message) {
  const card = input.closest('.quick-add-card');
  const feedback = card?.querySelector('.quick-add-feedback');
  if (!card || !feedback) {
    return;
  }

  card.classList.add('is-invalid');
  feedback.textContent = message;
}

function clearQuickAddState(input) {
  const card = input.closest('.quick-add-card');
  const feedback = card?.querySelector('.quick-add-feedback');
  if (!card || !feedback) {
    return;
  }

  card.classList.remove('is-invalid');
  feedback.textContent = '';
}

/* ── Quick-add label suggest ─────────────────────────────────────────────── */
function getLabelSuggestPopup() {
  if (!_labelSuggestEl) {
    _labelSuggestEl = document.createElement('div');
    _labelSuggestEl.id = 'labelSuggestPopup';
    _labelSuggestEl.className = 'label-suggest-popup';
    document.body.appendChild(_labelSuggestEl);
  }
  return _labelSuggestEl;
}

function isLabelSuggestOpen() {
  return Boolean(_labelSuggestEl?.classList.contains('is-open'));
}

function getLabelQueryAtCursor(input) {
  const val = input.value;
  const pos = input.selectionStart ?? val.length;
  const before = val.slice(0, pos);
  const match = before.match(/#([\w\-áéíóúüñÁÉÍÓÚÜÑ]*)$/u);
  if (match) {
    return { query: match[1].toLowerCase(), hashStart: pos - match[0].length };
  }
  return null;
}

function showLabelSuggest(input) {
  const info = getLabelQueryAtCursor(input);
  if (!info) { hideLabelSuggest(); return; }

  const labels = (window.KANDO?.labels || [])
    .filter(l => l.name.toLowerCase().includes(info.query))
    .slice(0, 8);

  if (!labels.length) { hideLabelSuggest(); return; }

  const popup = getLabelSuggestPopup();
  labelSuggestSourceInput = input;
  labelSuggestActiveIndex = -1;

  popup.innerHTML = '';
  labels.forEach(label => {
    const item = document.createElement('div');
    item.className = 'label-suggest-item';
    item.dataset.labelName = label.name;

    const dot = document.createElement('span');
    dot.className = 'label-suggest-dot';
    dot.style.background = label.color || DEFAULT_LABEL_COLOR;

    const text = document.createElement('span');
    text.textContent = label.name;

    item.append(dot, text);
    item.addEventListener('mousedown', e => {
      e.preventDefault();
      applyLabelSuggestion(input, label.name);
    });
    popup.append(item);
  });

  popup.classList.add('is-open');
  positionLabelSuggestPopup(input);
}

function hideLabelSuggest() {
  if (!_labelSuggestEl) return;
  _labelSuggestEl.classList.remove('is-open');
  _labelSuggestEl.innerHTML = '';
  labelSuggestSourceInput = null;
  labelSuggestActiveIndex = -1;
}

function positionLabelSuggestPopup(input) {
  const popup = getLabelSuggestPopup();
  const rect = input.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const popupH = popup.offsetHeight || 120;
  const top = spaceBelow > popupH + 8 || spaceBelow > 80
    ? rect.bottom + 4
    : rect.top - popupH - 4;

  popup.style.left = rect.left + 'px';
  popup.style.top = top + 'px';
  popup.style.minWidth = Math.max(160, rect.width) + 'px';
}

function applyLabelSuggestion(input, labelName) {
  const info = getLabelQueryAtCursor(input);
  if (!info) return;

  const val = input.value;
  const pos = input.selectionStart ?? val.length;
  const before = val.slice(0, info.hashStart);
  const after = val.slice(pos);
  const replacement = '#' + labelName;
  const tail = after.startsWith(' ') ? after : ' ' + after;

  input.value = before + replacement + tail;
  const newPos = before.length + replacement.length + 1;
  input.setSelectionRange(newPos, newPos);

  hideLabelSuggest();
  clearQuickAddState(input);
}

function navigateLabelSuggest(delta) {
  const popup = getLabelSuggestPopup();
  const items = [...popup.querySelectorAll('.label-suggest-item')];
  if (!items.length) return;

  items.forEach(i => i.classList.remove('is-active'));
  labelSuggestActiveIndex = Math.max(-1, Math.min(items.length - 1, labelSuggestActiveIndex + delta));
  if (labelSuggestActiveIndex >= 0) {
    items[labelSuggestActiveIndex].classList.add('is-active');
  }
}

/* ── Scroll preservation across reload ──────────────────────────────────── */
function bindMobileColumnScrollGate() {
  const wrapper = document.querySelector('.board-wrapper');
  const shell = document.querySelector('.board-shell');
  if (!wrapper) {
    return;
  }

  const mobileQuery = window.matchMedia(MOBILE_BOARD_QUERY);
  let gesture = null;

  const clearGesture = () => {
    gesture = null;
    wrapper.classList.remove('board-header-pan-active');
    if (!wrapper.classList.contains('board-task-drag-active')
      && !wrapper.classList.contains('board-horizontal-settling')) {
      wrapper.classList.remove('board-horizontal-locked');
    }
  };

  const syncHeaderCompactState = () => {
    wrapper.classList.toggle('board-scrolled-y', mobileQuery.matches && wrapper.scrollTop > MOBILE_HEADER_COMPACT_SCROLL_PX);
  };

  const syncColumnAffordances = () => {
    if (!shell) {
      return;
    }

    if (!mobileQuery.matches) {
      shell.classList.remove('board-can-pan-left', 'board-can-pan-right');
      return;
    }

    const snapPoints = getBoardColumnSnapPoints(wrapper);
    if (snapPoints.length < 2) {
      shell.classList.remove('board-can-pan-left', 'board-can-pan-right');
      return;
    }

    const nearest = resolveNearestBoardColumn(wrapper, snapPoints);
    if (!nearest) {
      shell.classList.remove('board-can-pan-left', 'board-can-pan-right');
      return;
    }

    shell.classList.toggle('board-can-pan-left', nearest.index > 0);
    shell.classList.toggle('board-can-pan-right', nearest.index < snapPoints.length - 1);
  };

  wrapper.addEventListener('touchstart', event => {
    if (!mobileQuery.matches || event.touches.length !== 1) {
      clearGesture();
      return;
    }

    setBoardHorizontalSettling(false);

    const touch = event.touches[0];
    const target = event.target instanceof Element ? event.target : null;
    const startsOnColumnHeader = Boolean(
      target?.closest('.column-header')
      && !target.closest('button, input, textarea, select, a')
    );
    gesture = {
      allowHorizontalScroll: startsOnColumnHeader,
      hasHorizontalIntent: false,
      startScrollLeft: wrapper.scrollLeft,
      startScrollTop: wrapper.scrollTop,
      startX: touch.clientX,
      startY: touch.clientY
    };
    wrapper.classList.toggle('board-header-pan-active', startsOnColumnHeader);
    wrapper.classList.toggle('board-horizontal-locked', !startsOnColumnHeader);
  }, { passive: true });

  wrapper.addEventListener('touchmove', event => {
    if (!gesture || !mobileQuery.matches || event.touches.length !== 1) {
      return;
    }

    const touch = event.touches[0];
    const deltaX = Math.abs(touch.clientX - gesture.startX);
    const deltaY = Math.abs(touch.clientY - gesture.startY);
    if (gesture.allowHorizontalScroll) {
      if (deltaY > MOBILE_HORIZONTAL_SCROLL_LOCK_PX && deltaY > deltaX) {
        wrapper.scrollTop = gesture.startScrollTop;
        event.preventDefault();
        return;
      }
      if (deltaX >= MOBILE_HORIZONTAL_SCROLL_LOCK_PX && deltaX > deltaY) {
        gesture.hasHorizontalIntent = true;
        suppressTaskClickUntil = Date.now() + 220;
      }
      return;
    }

    if (wrapper.scrollTop <= 0 && touch.clientY > gesture.startY) {
      wrapper.scrollTop = 0;
      event.preventDefault();
      return;
    }

    if (deltaX < MOBILE_HORIZONTAL_SCROLL_LOCK_PX || deltaX <= deltaY) {
      return;
    }

    suppressTaskClickUntil = Date.now() + 220;
    wrapper.scrollLeft = gesture.startScrollLeft;
    event.preventDefault();
  }, { passive: false });

  wrapper.addEventListener('touchend', () => {
    const shouldSnap = Boolean(gesture?.allowHorizontalScroll && gesture.hasHorizontalIntent);
    clearGesture();
    if (shouldSnap) {
      snapBoardToNearestColumn(wrapper);
      setBoardHorizontalSettling(true);
    }
  }, { passive: true });
  wrapper.addEventListener('touchcancel', clearGesture, { passive: true });
  wrapper.addEventListener('scroll', () => {
    syncHeaderCompactState();
    syncColumnAffordances();
  }, { passive: true });
  if (typeof mobileQuery.addEventListener === 'function') {
    mobileQuery.addEventListener('change', () => {
      syncHeaderCompactState();
      syncColumnAffordances();
    });
  } else if (typeof mobileQuery.addListener === 'function') {
    mobileQuery.addListener(() => {
      syncHeaderCompactState();
      syncColumnAffordances();
    });
  }
  syncHeaderCompactState();
  syncColumnAffordances();
}

/* ── Live sync: reload when another client (e.g. the iOS app) changes the board ── */
const BOARD_SYNC_INTERVAL_MS = 5000;

// Baseline is the board as this page shows it. Our own writes move it; anything else triggers a reload.
let boardSyncBaseline = null;
let boardSyncStale = false;
let boardSyncGeneration = 0;
let boardWritesInFlight = 0;
let boardWriteQueue = Promise.resolve();

async function fetchBoardSnapshot() {
  try {
    const response = await fetch(`/api/boards/${window.KANDO.activeBoardId}`, { headers: { Accept: 'application/json' } });
    return response.ok ? await response.text() : null;
  } catch (e) {
    return null; // offline or logged out
  }
}

// Writes run one at a time, between two snapshots: the one before catches what another client
// changed since the last poll, the one after becomes the new baseline.
function withBoardSync(send) {
  boardWritesInFlight++;
  boardSyncGeneration++;
  const run = boardWriteQueue.then(async () => {
    const before = await fetchBoardSnapshot();
    if (before !== null && boardSyncBaseline !== null && before !== boardSyncBaseline) {
      boardSyncStale = true;
    }
    try {
      return await send();
    } finally {
      const after = await fetchBoardSnapshot();
      if (after !== null) {
        boardSyncBaseline = after;
      }
      boardWritesInFlight--;
      boardSyncGeneration++;
    }
  });
  boardWriteQueue = run.catch(() => {});
  return run;
}

function startBoardSync() {
  const poll = async () => {
    if (document.hidden || boardWritesInFlight > 0) {
      return;
    }
    const generation = boardSyncGeneration;
    const snapshot = await fetchBoardSnapshot();
    if (snapshot === null || generation !== boardSyncGeneration) {
      return;
    }
    if (boardSyncBaseline === null) {
      boardSyncBaseline = snapshot;
    }
    boardSyncStale = boardSyncStale || snapshot !== boardSyncBaseline;
    if (boardSyncStale && isSafeToSyncReload()) {
      reloadPreservingScroll();
    }
  };
  window.setInterval(poll, BOARD_SYNC_INTERVAL_MS);
  document.addEventListener('visibilitychange', poll);
  poll();
}

// Never yank the page from under the user: skip while they are editing, dragging or have a dialog open.
function isSafeToSyncReload() {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
    && document.activeElement.value;
  const modalOpen = [...document.querySelectorAll('.modal-overlay')]
    .some(modal => modal.style.display && modal.style.display !== 'none');
  const dragging = document.querySelector('.sortable-chosen, .sortable-fallback, .task-card-pending');
  const composing = document.querySelector('.quick-add-card[data-parent-task-id]');
  return !typing && !modalOpen && !dragging && !composing && !document.querySelector('.board-edit-mode');
}

function reloadPreservingScroll() {
  const wrapper = document.querySelector('.board-wrapper');
  if (wrapper) {
    try {
      sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify({ x: wrapper.scrollLeft, y: wrapper.scrollTop }));
    } catch (e) { /* ignore */ }
  }
  location.reload();
}

function restoreBoardScroll() {
  let pos;
  try {
    const raw = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) return false;
    pos = JSON.parse(raw);
    sessionStorage.removeItem(SCROLL_STORAGE_KEY);
  } catch (e) { return false; }
  const wrapper = document.querySelector('.board-wrapper');
  if (wrapper && pos) {
    wrapper.scrollLeft = pos.x || 0;
    wrapper.scrollTop  = pos.y || 0;
    return true;
  }
  return false;
}

function getBoardColumnSnapPoints(wrapper = document.querySelector('.board-wrapper')) {
  if (!wrapper) {
    return [];
  }

  const wrapperRect = wrapper.getBoundingClientRect();
  return [...document.querySelectorAll('.column[data-col-id]')].map((column, index) => {
    const columnRect = column.getBoundingClientRect();
    return {
      column,
      index,
      left: Math.max(0, (columnRect.left - wrapperRect.left) + wrapper.scrollLeft)
    };
  });
}

function resolveNearestBoardColumn(wrapper = document.querySelector('.board-wrapper'), snapPoints = getBoardColumnSnapPoints(wrapper)) {
  if (!wrapper || !snapPoints.length) {
    return null;
  }

  return snapPoints.reduce((nearest, point) => {
    if (!nearest) {
      return point;
    }
    const currentDistance = Math.abs(point.left - wrapper.scrollLeft);
    const nearestDistance = Math.abs(nearest.left - wrapper.scrollLeft);
    return currentDistance < nearestDistance ? point : nearest;
  }, null);
}

function snapBoardToNearestColumn(wrapper = document.querySelector('.board-wrapper')) {
  const nearest = resolveNearestBoardColumn(wrapper);
  if (!wrapper || !nearest) {
    return;
  }

  wrapper.scrollTo({
    left: nearest.left,
    behavior: 'smooth'
  });
}

function findTodayColumnWithTasks() {
  return [...document.querySelectorAll('.column[data-col-id]')].find(column => {
    const name = column.querySelector('.column-title')?.textContent?.trim().toLowerCase();
    if (name !== 'hoy') {
      return false;
    }
    return column.querySelectorAll('.task-card[data-task-id]').length > 0;
  }) || null;
}

function focusInitialMobileColumn(hasRestoredScroll) {
  if (hasRestoredScroll || !window.matchMedia(MOBILE_BOARD_QUERY).matches) {
    return;
  }

  const wrapper = document.querySelector('.board-wrapper');
  const todayColumn = findTodayColumnWithTasks();
  if (!wrapper || !todayColumn) {
    return;
  }

  const wrapperRect = wrapper.getBoundingClientRect();
  const todayRect = todayColumn.getBoundingClientRect();
  const targetLeft = Math.max(0, (todayRect.left - wrapperRect.left) + wrapper.scrollLeft);

  requestAnimationFrame(() => {
    wrapper.scrollLeft = targetLeft;
  });
}

function setBoardTaskDragLock(isActive, releaseDelay = 0) {
  const wrapper = document.querySelector('.board-wrapper');
  if (!wrapper) {
    return;
  }

  if (boardTaskDragUnlockTimer) {
    window.clearTimeout(boardTaskDragUnlockTimer);
    boardTaskDragUnlockTimer = null;
  }

  if (isActive) {
    wrapper.classList.add('board-task-drag-active');
    wrapper.classList.add('board-horizontal-locked');
    return;
  }

  const release = () => {
    const currentWrapper = document.querySelector('.board-wrapper');
    currentWrapper?.classList.remove('board-task-drag-active');
    if (currentWrapper
      && !currentWrapper.classList.contains('board-horizontal-settling')
      && !currentWrapper.classList.contains('board-header-pan-active')) {
      currentWrapper.classList.remove('board-horizontal-locked');
    }
    boardTaskDragUnlockTimer = null;
  };

  if (releaseDelay > 0) {
    boardTaskDragUnlockTimer = window.setTimeout(release, releaseDelay);
    return;
  }

  release();
}

function setBoardHorizontalSettling(isActive) {
  const wrapper = document.querySelector('.board-wrapper');
  if (!wrapper) {
    return;
  }

  if (boardHorizontalSettleTimer) {
    window.clearTimeout(boardHorizontalSettleTimer);
    boardHorizontalSettleTimer = null;
  }

  if (!isActive) {
    wrapper.classList.remove('board-horizontal-settling');
    if (!wrapper.classList.contains('board-task-drag-active')
      && !wrapper.classList.contains('board-header-pan-active')) {
      wrapper.classList.remove('board-horizontal-locked');
    }
    return;
  }

  wrapper.classList.add('board-horizontal-settling');
  wrapper.classList.add('board-horizontal-locked');
  boardHorizontalSettleTimer = window.setTimeout(() => {
    const currentWrapper = document.querySelector('.board-wrapper');
    currentWrapper?.classList.remove('board-horizontal-settling');
    if (currentWrapper
      && !currentWrapper.classList.contains('board-task-drag-active')
      && !currentWrapper.classList.contains('board-header-pan-active')) {
      currentWrapper.classList.remove('board-horizontal-locked');
    }
    boardHorizontalSettleTimer = null;
  }, MOBILE_BOARD_SETTLE_LOCK_MS);
}

/* ── Task cards ───────────────────────────────────────────────────────────── */
function bindTaskCardInteractions() {
  document.querySelectorAll('.task-card[data-task-id]').forEach(card => {
    if (card.dataset.boundCard === 'true') {
      return;
    }

    card.dataset.boundCard = 'true';
    card.addEventListener('click', event => {
      if (Date.now() < suppressTaskClickUntil) {
        event.preventDefault();
        return;
      }
      openTask(parseInt(card.dataset.taskId, 10));
    });
    card.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
      openTask(parseInt(card.dataset.taskId, 10));
    });

    syncTaskCardPresentation(card);
    if (card.querySelector('.task-add-subtask')) {
      bindAddSubtaskButton(card.querySelector('.task-add-subtask'));
    }
    if (card.querySelector('.subtask-complete-btn')) {
      bindSubtaskCompletionButton(card.querySelector('.subtask-complete-btn'));
    }
    if (card.querySelector('.task-delete-btn')) {
      bindDeleteTaskButton(card.querySelector('.task-delete-btn'));
    }
    bindMobileTaskSwipe(card);
  });
}

function bindMobileTaskSwipe(card) {
  if (card.dataset.boundMobileSwipe === 'true') {
    return;
  }

  card.dataset.boundMobileSwipe = 'true';
  card.addEventListener('touchstart', event => {
    if (!window.matchMedia(MOBILE_BOARD_QUERY).matches || event.touches.length !== 1 || dragState) {
      clearMobileTaskSwipeState();
      return;
    }

    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('button, input, textarea, select, a')) {
      clearMobileTaskSwipeState();
      return;
    }

    const touch = event.touches[0];
    mobileTaskSwipeState = {
      card,
      intent: null,
      startX: touch.clientX,
      startY: touch.clientY
    };
  }, { passive: true });

  card.addEventListener('touchmove', event => {
    if (!mobileTaskSwipeState || mobileTaskSwipeState.card !== card || event.touches.length !== 1 || dragState) {
      return;
    }

    const touch = event.touches[0];
    const deltaX = touch.clientX - mobileTaskSwipeState.startX;
    const deltaY = Math.abs(touch.clientY - mobileTaskSwipeState.startY);
    const distanceX = Math.abs(deltaX);
    const horizontalGesture = distanceX >= MOBILE_TASK_SWIPE_X
      && distanceX > deltaY * MOBILE_TASK_SWIPE_AXIS_BIAS;
    const intent = resolveMobileTaskSwipeIntent(card, deltaX, deltaY);

    clearMobileTaskSwipePreview(card);
    if (!intent) {
      mobileTaskSwipeState.intent = null;
      if (horizontalGesture) {
        suppressTaskClickUntil = Date.now() + 220;
        event.preventDefault();
      }
      return;
    }

    mobileTaskSwipeState.intent = intent;
    suppressTaskClickUntil = Date.now() + 220;
    event.preventDefault();

    if (intent.type === 'nest') {
      card.classList.add('task-card-nesting');
      intent.rootCard.classList.add('task-card-drop-target');
      return;
    }

    card.classList.add('task-card-detaching');
  }, { passive: false });

  card.addEventListener('touchend', () => {
    commitMobileTaskSwipe(card);
  }, { passive: true });
  card.addEventListener('touchcancel', () => {
    clearMobileTaskSwipeState();
  }, { passive: true });
}

function resolveMobileTaskSwipeIntent(card, deltaX, deltaY) {
  const distanceX = Math.abs(deltaX);
  if (distanceX < MOBILE_TASK_SWIPE_X || distanceX <= deltaY * MOBILE_TASK_SWIPE_AXIS_BIAS) {
    return null;
  }

  if (deltaX < 0) {
    return card.dataset.parentTaskId ? { type: 'detach' } : null;
  }

  const target = resolveNestParentForCard(card);
  if (!target || card.dataset.parentTaskId === String(target.parentId)) {
    return null;
  }

  return { type: 'nest', parentId: target.parentId, rootCard: target.rootCard };
}

function commitMobileTaskSwipe(card) {
  const state = mobileTaskSwipeState;
  if (!state || state.card !== card) {
    clearMobileTaskSwipeState();
    return;
  }

  const intent = state.intent;
  clearMobileTaskSwipeState();
  if (!intent) {
    return;
  }

  const list = card.closest('.task-list');
  const columnId = parseInt(list.dataset.colId, 10);
  let parentTaskId = null;

  if (intent.type === 'nest') {
    const children = getDirectSubtaskElements(card);
    moveCardAfterSubtree(card, intent.rootCard, list);
    setTaskAsSubtask(card, intent.parentId, columnId);
    children.forEach(child => setTaskAsRoot(child, columnId));
    parentTaskId = intent.parentId;
  } else {
    setTaskAsRoot(card, columnId);
  }

  suppressTaskClickUntil = Date.now() + 300;
  api('POST', `/api/tasks/${parseInt(card.dataset.taskId, 10)}/move`, {
    targetColumnId: columnId,
    newPosition: getTaskIndex(card),
    parentTaskId
  }).catch(async error => {
    await showAlertModal(await extractApiErrorMessage(error, 'No he podido mover la tarea.'));
    location.reload();
  });
}

function clearMobileTaskSwipeState() {
  if (mobileTaskSwipeState?.card) {
    clearMobileTaskSwipePreview(mobileTaskSwipeState.card);
  }
  mobileTaskSwipeState = null;
}

function clearMobileTaskSwipePreview(card) {
  clearTaskDropTargets();
  card.classList.remove('task-card-nesting');
  card.classList.remove('task-card-detaching');
}

function bindDeleteTaskButton(button) {
  if (button.dataset.boundDelete === 'true') {
    return;
  }

  button.dataset.boundDelete = 'true';
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (Date.now() < suppressTaskClickUntil) return;
    const taskId = parseInt(event.currentTarget.dataset.taskId, 10);
    requestDeleteTask(taskId);
  });
}

function requestDeleteTask(taskId) {
  if (!taskId) {
    return;
  }

  const modal = document.getElementById('deleteTaskModal');
  const confirmButton = document.getElementById('deleteTaskConfirmButton');
  if (!modal || !confirmButton) {
    return;
  }

  pendingDeleteTaskId = taskId;
  confirmButton.disabled = false;
  confirmButton.textContent = 'Eliminar tarea';
  modal.style.display = 'flex';
  setTimeout(() => confirmButton.focus(), 50);
}

function closeDeleteTaskModal() {
  pendingDeleteTaskId = null;
  const modal = document.getElementById('deleteTaskModal');
  if (modal) {
    modal.style.display = 'none';
  }
}

function closeDeleteTaskModalOutside(event) {
  if (event.target === document.getElementById('deleteTaskModal')) {
    closeDeleteTaskModal();
  }
}

function confirmDeleteTask() {
  if (!pendingDeleteTaskId) {
    closeDeleteTaskModal();
    return;
  }

  const taskId = pendingDeleteTaskId;
  const card = document.querySelector(`.task-card[data-task-id="${taskId}"]`);
  const hadSubtasks = card ? getDirectSubtaskElements(card).length > 0 : true;
  closeDeleteTaskModal();
  if (document.getElementById('taskModal').style.display !== 'none') {
    closeModal();
  }
  if (card) {
    card.hidden = true;
  }

  api('DELETE', `/api/tasks/${taskId}`)
    .then(() => {
      // Deleting a parent promotes its subtasks server-side; let the server render that.
      if (hadSubtasks) {
        reloadPreservingScroll();
      } else {
        card.remove();
      }
    })
    .catch(async error => {
      if (card) {
        card.hidden = false;
      }
      showAlertModal(await extractApiErrorMessage(error, 'No he podido eliminar la tarea.'));
    });
}

/* ── Task modal ───────────────────────────────────────────────────────────── */
function bindModalPickers() {
  document.getElementById('labelCpickerTrigger').addEventListener('click', e => {
    e.stopPropagation();
    toggleCpicker('labelCpicker');
  });
  document.getElementById('parentCpickerTrigger').addEventListener('click', e => {
    e.stopPropagation();
    toggleCpicker('parentCpicker');
  });
  document.getElementById('labelCpickerTrigger').addEventListener('keydown', event => {
    handleCpickerTriggerKeydown(event, 'labelCpicker');
  });
  document.getElementById('parentCpickerTrigger').addEventListener('keydown', event => {
    handleCpickerTriggerKeydown(event, 'parentCpicker');
  });

  document.getElementById('modalLabelSearch').addEventListener('input', renderLabelPicker);
  document.getElementById('modalParentSearch').addEventListener('input', renderParentPicker);
  document.getElementById('modalLabelSearch').addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeCpicker('labelCpicker');
      document.getElementById('labelCpickerTrigger')?.focus();
    }
  });
  document.getElementById('modalParentSearch').addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeCpicker('parentCpicker');
      document.getElementById('parentCpickerTrigger')?.focus();
    }
  });

  // Close on outside click
  document.addEventListener('click', e => {
    if (!e.target.closest('#labelCpicker'))  closeCpicker('labelCpicker');
    if (!e.target.closest('#parentCpicker')) closeCpicker('parentCpicker');
  });
}

function handleCpickerTriggerKeydown(event, pickerId) {
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'ArrowDown') {
    if (event.key === 'Escape') {
      closeCpicker(pickerId);
    }
    return;
  }

  event.preventDefault();
  toggleCpicker(pickerId);
}

// A subtask always carries its parent's label — lock the picker instead of letting the user
// pick a different one and silently detach it (see setLabelSelection).
function syncLabelPickerLock() {
  const el = document.getElementById('labelCpicker');
  if (!el) return;
  const locked = Boolean(currentParentTaskId);
  el.classList.toggle('cpicker-locked', locked);
  document.getElementById('labelCpickerTrigger')?.setAttribute('aria-disabled', locked ? 'true' : 'false');
  if (locked) closeCpicker('labelCpicker');
}

function toggleCpicker(id) {
  if (id === 'labelCpicker' && currentParentTaskId) return;
  const el = document.getElementById(id);
  if (!el) return;
  if (el.classList.contains('is-open')) {
    closeCpicker(id);
    return;
  }

  openCpicker(id);
}

function openCpicker(id) {
  const el = document.getElementById(id);
  if (!el) return;

  closeCpicker('labelCpicker');
  closeCpicker('parentCpicker');
  activeCpickerId = id;
  el.classList.add('is-open');
  el.querySelector('.cpicker-trigger')?.setAttribute('aria-expanded', 'true');
  el.querySelector('.cpicker-dropdown').style.display = 'flex';
  if (id === 'labelCpicker') renderLabelPicker();
  if (id === 'parentCpicker') renderParentPicker();
  syncOpenCpickerPosition();
  requestAnimationFrame(() => {
    syncOpenCpickerPosition();
    el.querySelector('.cpicker-search')?.focus();
  });
}

function closeCpicker(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (activeCpickerId === id) {
    activeCpickerId = null;
  }
  el.classList.remove('is-open');
  el.querySelector('.cpicker-trigger')?.setAttribute('aria-expanded', 'false');
  const dd = el.querySelector('.cpicker-dropdown');
  if (dd) {
    dd.style.display = 'none';
    dd.style.top = '';
    dd.style.bottom = '';
    dd.style.left = '';
    dd.style.width = '';
    dd.style.maxHeight = '';
  }
  const s = el.querySelector('.cpicker-search');
  if (s) s.value = '';
}

function syncOpenCpickerPosition() {
  if (!activeCpickerId) {
    return;
  }

  const picker = document.getElementById(activeCpickerId);
  const trigger = picker?.querySelector('.cpicker-trigger');
  const dropdown = picker?.querySelector('.cpicker-dropdown');
  const results = dropdown?.querySelector('.cpicker-results');
  if (!picker || !trigger || !dropdown || !results || !picker.classList.contains('is-open')) {
    return;
  }

  const rect = trigger.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const modalRect = picker.closest('.modal')?.getBoundingClientRect() || null;
  const desiredWidth = Math.max(PICKER_MIN_WIDTH, Math.min(PICKER_MAX_WIDTH, rect.width));
  const width = Math.min(desiredWidth, viewportWidth - PICKER_VIEWPORT_GAP * 2);
  const left = Math.max(
    PICKER_VIEWPORT_GAP,
    Math.min(rect.left, viewportWidth - width - PICKER_VIEWPORT_GAP)
  );
  const availableBelow = viewportHeight - rect.bottom - PICKER_VIEWPORT_GAP;
  const availableAbove = rect.top - PICKER_VIEWPORT_GAP;
  const modalSpaceBelow = modalRect ? modalRect.bottom - rect.bottom : availableBelow;
  const preferAboveFromModal = Boolean(modalRect) && modalSpaceBelow < 260;
  const shouldOpenAbove = preferAboveFromModal || (availableBelow < 250 && availableAbove > availableBelow);
  const panelHeight = Math.max(210, Math.min(360, (shouldOpenAbove ? availableAbove : availableBelow) - PICKER_PANEL_OFFSET));

  dropdown.style.left = `${left}px`;
  dropdown.style.width = `${width}px`;
  dropdown.style.maxHeight = `${panelHeight}px`;
  results.style.maxHeight = `${Math.max(120, panelHeight - 76)}px`;

  if (shouldOpenAbove) {
    dropdown.style.top = 'auto';
    dropdown.style.bottom = `${viewportHeight - rect.top + PICKER_PANEL_OFFSET}px`;
  } else {
    dropdown.style.top = `${Math.min(viewportHeight - PICKER_VIEWPORT_GAP, rect.bottom + PICKER_PANEL_OFFSET)}px`;
    dropdown.style.bottom = 'auto';
  }
}

function openCreateModal() {
  const firstColumn = document.querySelector('.column[data-col-id]');
  if (!firstColumn) {
    return;
  }

  closeInlineSubtaskDrafts();
  currentTaskId = null;
  currentTaskColumnId = parseInt(firstColumn.dataset.colId, 10);
  modalOriginColumnId = currentTaskColumnId;
  currentParentTaskId = null;
  currentLabelId = null;

  document.getElementById('modalTitle').textContent = 'Nueva tarea';
  document.getElementById('modalTaskTitle').value = '';
  document.getElementById('modalTaskNotes').value = '';
  document.getElementById('modalTaskDue').value = '';
  document.getElementById('modalParentSearch').value = '';
  document.getElementById('modalLabelSearch').value = '';
  toggleDeleteButton(false);
  setModalTabsVisible(false);

  renderParentPicker();
  renderLabelPicker();
  renderModalSubtasks(null);
  showModal();
}

function openTask(taskId) {
  closeInlineSubtaskDrafts();
  fetch(`/api/tasks/${taskId}`)
    .then(response => response.json())
    .then(task => {
      currentTaskId = task.id;
      currentTaskColumnId = task.columnId
        || parseInt(document.querySelector(`.task-card[data-task-id="${task.id}"]`)?.dataset.columnId || 0, 10);
      modalOriginColumnId = currentTaskColumnId;
      currentParentTaskId = task.parentTaskId || null;
      currentLabelId = task.primaryLabel?.id || task.labels?.[0]?.id || null;

      document.getElementById('modalTitle').textContent = 'Editar tarea';
      document.getElementById('modalTaskTitle').value = task.title;
      document.getElementById('modalTaskNotes').value = task.notes || '';
      document.getElementById('modalTaskDue').value = task.dueDate || '';
      document.getElementById('modalParentSearch').value = '';
      document.getElementById('modalLabelSearch').value = '';
      toggleDeleteButton(true);
      setModalTabsVisible(true);
      switchModalTab('details');

      renderParentPicker();
      syncLabelPickerLock();
      renderLabelPicker();
      renderModalSubtasks(task);
      showModal();
    });
}

function showModal() {
  document.getElementById('taskModal').style.display = 'flex';
  setTimeout(() => document.getElementById('modalTaskTitle').focus(), 50);
}

function setModalTabsVisible(visible) {
  const strip = document.getElementById('modalTabStrip');
  if (strip) strip.style.display = visible ? 'flex' : 'none';
  if (!visible) {
    document.getElementById('modalBodyDetails').style.display = '';
    document.getElementById('modalBodyHistory').style.display = 'none';
  }
}

function switchModalTab(tab) {
  const isDetails = tab === 'details';
  document.getElementById('modalBodyDetails').style.display = isDetails ? '' : 'none';
  document.getElementById('modalBodyHistory').style.display = isDetails ? 'none' : '';
  document.getElementById('tabBtnDetails').classList.toggle('active', isDetails);
  document.getElementById('tabBtnHistory').classList.toggle('active', !isDetails);

  if (!isDetails && currentTaskId) {
    loadTaskHistory(currentTaskId);
  }
}

function loadTaskHistory(taskId) {
  const list = document.getElementById('taskHistoryList');
  list.innerHTML = '<p class="history-loading">Cargando…</p>';

  fetch(`/api/tasks/${taskId}/history`)
    .then(r => r.json())
    .then(entries => {
      list.innerHTML = '';
      if (!entries.length) {
        list.innerHTML = '<p class="history-empty">Sin historial de columnas.</p>';
        return;
      }
      entries.forEach((entry, i) => {
        const isLast = i === entries.length - 1;
        const isDone = entry.done === 'true';
        const isCreated = entry.eventType === HISTORY_EVENT_CREATED;
        const row = document.createElement('div');
        row.className = 'history-entry'
          + (isLast ? ' history-entry-last' : '')
          + (isDone ? ' history-entry-done' : '')
          + (isCreated ? ' history-entry-created' : '');

        const dot = document.createElement('div');
        dot.className = 'history-dot';

        const body = document.createElement('div');
        body.className = 'history-entry-body';

        const title = document.createElement('span');
        title.className = 'history-col-name';
        title.textContent = entry.columnName;

        if (isCreated) {
          const createdBadge = document.createElement('span');
          createdBadge.className = 'history-created-badge';
          createdBadge.textContent = 'Creada';
          title.appendChild(createdBadge);
        }

        if (isDone) {
          const doneBadge = document.createElement('span');
          doneBadge.className = 'history-done-badge';
          doneBadge.textContent = 'Finalizado';
          title.appendChild(doneBadge);
        }

        const date = document.createElement('span');
        date.className = 'history-date';
        date.textContent = entry.movedAt;

        body.append(title, date);
        row.append(dot, body);
        list.appendChild(row);
      });
    })
    .catch(() => { list.innerHTML = '<p class="history-empty">Error al cargar el historial.</p>'; });
}

function toggleDeleteButton(visible) {
  const button = document.getElementById('modalDeleteButton');
  if (!button) {
    return;
  }
  button.style.visibility = visible ? 'visible' : 'hidden';
  button.style.pointerEvents = visible ? 'auto' : 'none';
}

function renderParentPicker() {
  const searchTerm = document.getElementById('modalParentSearch').value.trim().toLowerCase();
  const allOptions = collectParentOptions();
  const options = allOptions
    .filter(option => !searchTerm || option.text.toLowerCase().includes(searchTerm))
    .slice(0, PARENT_RESULTS_LIMIT);

  const chips = document.getElementById('parentChips');
  const placeholder = document.getElementById('parentPlaceholder');
  const selected = allOptions.find(option => option.id === currentParentTaskId);
  chips.querySelectorAll('.cpicker-chip').forEach(c => c.remove());
  if (currentParentTaskId && selected) {
    placeholder.style.display = 'none';
    const chip = document.createElement('span');
    chip.className = 'cpicker-chip cpicker-chip-parent';
    chip.title = selected.text;
    const text = document.createElement('span');
    text.textContent = selected.title;
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'cpicker-chip-remove';
    rm.textContent = '×';
    rm.addEventListener('click', event => {
      event.stopPropagation();
      setParentSelection(null, modalOriginColumnId);
    });
    chip.append(text, rm);
    chips.insertBefore(chip, null);
  } else {
    placeholder.style.display = '';
  }

  renderCpickerGroups(
    document.getElementById('modalParentResults'),
    [
      {
        title: searchTerm ? 'Coincidencias' : 'Tareas disponibles',
        options
      }
    ],
    option => {
      setParentSelection(option.id, option.columnId);
      closeCpicker('parentCpicker');
    },
    'No he encontrado ninguna tarea compatible.'
  );
  syncOpenCpickerPosition();
}

function renderLabelPicker() {
  const rawSearchTerm = document.getElementById('modalLabelSearch').value.trim();
  const searchTerm = rawSearchTerm.toLowerCase();
  const labels = window.KANDO.labels || [];
  const selectedLabel = getCurrentLabel();

  const chips = document.getElementById('labelChips');
  const placeholder = document.getElementById('labelPlaceholder');
  chips.querySelectorAll('.cpicker-chip').forEach(c => c.remove());
  if (selectedLabel) {
    placeholder.style.display = 'none';
    const chip = document.createElement('span');
    chip.className = 'cpicker-chip';
    chip.style.background = selectedLabel.color + '22';
    chip.style.color = selectedLabel.color;
    const text = document.createElement('span');
    text.textContent = selectedLabel.name;
    const rm = document.createElement('button');
    rm.type = 'button'; rm.className = 'cpicker-chip-remove'; rm.textContent = '×';
    rm.addEventListener('click', e => { e.stopPropagation(); clearLabelSelection(); });
    chip.append(text, rm);
    chips.insertBefore(chip, null);
  } else {
    placeholder.style.display = '';
  }

  renderCpickerGroups(
    document.getElementById('modalLabelResults'),
    buildLabelPickerGroups(labels, searchTerm, rawSearchTerm),
    option => {
      if (option.kind === 'create') {
        createLabelFromPicker(option.rawValue);
        return;
      }

      setLabelSelection(option.id);
      closeCpicker('labelCpicker');
    },
    searchTerm ? 'No hay etiquetas que coincidan con esa búsqueda.' : 'No hay etiquetas disponibles.'
  );
  syncOpenCpickerPosition();
}

function renderCpickerGroups(container, groups, onPick, emptyText) {
  container.innerHTML = '';
  const nonEmptyGroups = groups.filter(group => group.options.length);
  if (!nonEmptyGroups.length) {
    const el = document.createElement('div');
    el.className = 'cpicker-empty';
    el.textContent = emptyText;
    container.appendChild(el);
    return;
  }

  nonEmptyGroups.forEach(group => {
    const groupEl = document.createElement('div');
    groupEl.className = 'cpicker-group';

    if (group.title) {
      const title = document.createElement('div');
      title.className = 'cpicker-group-title';
      title.textContent = group.title;
      groupEl.appendChild(title);
    }

    group.options.forEach(option => {
      groupEl.appendChild(buildCpickerOption(option, onPick));
    });

    container.appendChild(groupEl);
  });
}

function buildCpickerOption(option, onPick) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'cpicker-option';

  if (option.color) {
    const dot = document.createElement('span');
    dot.className = 'cpicker-option-dot';
    dot.style.background = option.color;
    row.appendChild(dot);
  }

  const copy = document.createElement('div');
  copy.className = 'cpicker-option-copy';

  const title = document.createElement('span');
  title.className = 'cpicker-option-title';
  title.textContent = option.title || option.text;
  copy.appendChild(title);

  if (option.meta) {
    const meta = document.createElement('span');
    meta.className = 'cpicker-option-meta';
    meta.textContent = option.meta;
    copy.appendChild(meta);
  }

  row.appendChild(copy);

  if (option.action) {
    const action = document.createElement('span');
    action.className = 'cpicker-option-action';
    action.textContent = option.action;
    row.appendChild(action);
  }

  row.addEventListener('click', () => onPick(option));
  return row;
}

function buildLabelPickerGroups(labels, searchTerm, rawSearchTerm) {
  const matchingLabels = labels
    .filter(label => !searchTerm || label.name.toLowerCase().includes(searchTerm))
    .slice(0, LABEL_RESULTS_LIMIT);
  const recentIds = collectRecentLabelIds();
  const recentIdSet = new Set(recentIds);
  const recentLabels = matchingLabels
    .filter(label => recentIdSet.has(label.id))
    .slice(0, RECENT_LABEL_LIMIT);
  const recentLabelIdSet = new Set(recentLabels.map(label => label.id));
  const remainingLabels = matchingLabels.filter(label => !recentLabelIdSet.has(label.id));
  const groups = [];

  if (recentLabels.length) {
    groups.push({
      title: 'Etiquetas recientes',
      options: recentLabels.map(label => ({
        id: label.id,
        title: label.name,
        color: label.color
      }))
    });
  }

  if (remainingLabels.length) {
    groups.push({
      title: recentLabels.length ? 'Todas las etiquetas' : (searchTerm ? 'Coincidencias' : 'Etiquetas'),
      options: remainingLabels.map(label => ({
        id: label.id,
        title: label.name,
        color: label.color
      }))
    });
  }

  if (rawSearchTerm && !labels.some(label => label.name.toLowerCase() === searchTerm)) {
    groups.push({
      title: '',
      options: [{
        kind: 'create',
        title: rawSearchTerm,
        meta: 'Crear etiqueta nueva',
        action: 'Nueva',
        rawValue: rawSearchTerm
      }]
    });
  }

  return groups;
}

function collectRecentLabelIds() {
  const counts = new Map();

  document.querySelectorAll('.task-card[data-task-id][data-label-id]').forEach(card => {
    const labelId = card.dataset.labelId ? parseInt(card.dataset.labelId, 10) : null;
    if (!labelId) {
      return;
    }

    counts.set(labelId, (counts.get(labelId) || 0) + 1);
  });

  const orderedIds = [...counts.entries()]
    .sort((first, second) => second[1] - first[1])
    .map(([labelId]) => labelId);

  if (orderedIds.length) {
    return orderedIds.slice(0, RECENT_LABEL_LIMIT);
  }

  return (window.KANDO.labels || [])
    .slice(0, RECENT_LABEL_LIMIT)
    .map(label => label.id);
}

function collectParentOptions() {
  return [...document.querySelectorAll('.task-card[data-task-id]')]
    .filter(card => !card.dataset.parentTaskId)
    .filter(card => parseInt(card.dataset.taskId, 10) !== currentTaskId)
    .filter(card => {
      if (!currentLabelId) return true;
      const cardLabelId = card.dataset.labelId ? parseInt(card.dataset.labelId, 10) : null;
      return cardLabelId === currentLabelId;
    })
    .map(card => {
      const column = card.closest('.column');
      const columnName = column.querySelector('.column-title').textContent.trim();
      const title = card.querySelector('.task-title').textContent.trim();
      return {
        id: parseInt(card.dataset.taskId, 10),
        columnId: parseInt(card.dataset.columnId, 10),
        labelId: card.dataset.labelId ? parseInt(card.dataset.labelId, 10) : null,
        title,
        text: `${columnName} · ${title}`,
        meta: columnName
      };
    });
}

function setParentSelection(parentTaskId, columnId) {
  currentParentTaskId = parentTaskId;
  currentTaskColumnId = parentTaskId ? columnId : modalOriginColumnId;
  if (currentParentTaskId) {
    const selectedParent = collectParentOptions().find(option => option.id === currentParentTaskId);
    currentLabelId = selectedParent?.labelId || null;
  }
  syncLabelPickerLock();
  renderLabelPicker();
  renderParentPicker();
}

function setLabelSelection(labelId) {
  currentLabelId = labelId;
  if (currentParentTaskId) {
    const selectedParent = collectParentOptions().find(option => option.id === currentParentTaskId);
    if (!selectedParent || selectedParent.labelId !== currentLabelId) {
      currentParentTaskId = null;
      currentTaskColumnId = modalOriginColumnId;
    }
  }
  renderParentPicker();
  renderLabelPicker();
}

function clearLabelSelection() {
  setLabelSelection(null);
}

function getCurrentLabel() {
  return (window.KANDO.labels || []).find(label => label.id === currentLabelId) || null;
}

function createLabelFromPicker(name) {
  const labelName = name.trim();
  if (!labelName) {
    return;
  }

  api('POST', '/api/labels', { name: labelName, color: DEFAULT_LABEL_COLOR, boardId: window.KANDO.activeBoardId })
    .then(label => {
      window.KANDO.labels.push(label);
      setLabelSelection(label.id);
      refreshBoardLabelUi();
      closeCpicker('labelCpicker');
    })
    .catch(async error => {
      showAlertModal(await extractApiErrorMessage(error, 'No he podido crear la etiqueta.'));
    });
}

function saveTask() {
  const title = document.getElementById('modalTaskTitle').value.trim();
  if (!title) {
    document.getElementById('modalTaskTitle').focus();
    return;
  }

  if (!currentTaskId && !currentLabelId) {
    highlightRequiredLabelPicker();
    return;
  }

  const notes = document.getElementById('modalTaskNotes').value || null;
  const dueDate = document.getElementById('modalTaskDue').value || null;

  if (currentTaskId) {
    api('PUT', `/api/tasks/${currentTaskId}`, {
      title,
      notes,
      dueDate,
      labelId: currentLabelId,
      columnId: currentTaskColumnId,
      parentTaskId: currentParentTaskId
    }).then(() => {
      clearColumnSortState(modalOriginColumnId);
      clearColumnSortState(currentTaskColumnId);
      reloadPreservingScroll();
    }).catch(async error => {
        showAlertModal(await extractApiErrorMessage(error, 'No he podido guardar la tarea.'));
      });
    return;
  }

  api('POST', '/api/tasks/quick', { title, columnId: currentTaskColumnId, labelId: currentLabelId })
    .then(task => api('PUT', `/api/tasks/${task.id}`, {
      title,
      notes,
      dueDate,
      labelId: currentLabelId,
      columnId: currentTaskColumnId,
      parentTaskId: currentParentTaskId
    }))
    .then(() => {
      clearColumnSortState(currentTaskColumnId);
      reloadPreservingScroll();
    })
    .catch(async error => {
      showAlertModal(await extractApiErrorMessage(error, 'No he podido crear la tarea.'));
    });
}

function deleteCurrentTask() {
  if (!currentTaskId) {
    return;
  }
  requestDeleteTask(currentTaskId);
}

function closeModal() {
  closeCpicker('labelCpicker');
  closeCpicker('parentCpicker');
  renderModalSubtasks(null);
  document.getElementById('taskModal').style.display = 'none';
  setModalTabsVisible(false);
  currentTaskId = null;
  currentTaskColumnId = null;
  modalOriginColumnId = null;
  currentParentTaskId = null;
  currentLabelId = null;
  toggleDeleteButton(false);
}

function closeModalOutside(event) {
  if (event.target === document.getElementById('taskModal')) {
    closeModal();
  }
}

/* ── Helpers ──────────────────────────────────────────────────────────────── */
function highlightRequiredLabelPicker() {
  const field = document.querySelector('.cpicker-field[data-picker="label"]');
  if (!field) {
    openCpicker('labelCpicker');
    return;
  }

  field.classList.add('cpicker-field-required');
  openCpicker('labelCpicker');

  window.clearTimeout(highlightRequiredLabelPicker.timeoutId);
  highlightRequiredLabelPicker.timeoutId = window.setTimeout(() => {
    field.classList.remove('cpicker-field-required');
  }, 1800);
}

function updateTaskCompletion(taskId, completed, options = {}) {
  syncTaskCompletionState(taskId, completed, options);
  return api('PUT', `/api/tasks/${taskId}/completion`, { completed })
    .then(task => {
      syncTaskCompletionState(taskId, task?.completed ?? completed, options);
      return task;
    })
    .catch(async error => {
      syncTaskCompletionState(taskId, !completed, options);
      if (!options.silent) {
        showAlertModal(await extractApiErrorMessage(error, 'No he podido actualizar la subtarea.'));
      }
      throw error;
    });
}

function syncTaskCompletionState(taskId, completed, options = {}) {
  const card = document.querySelector(`.task-card[data-task-id="${taskId}"]`);
  if (card) {
    card.dataset.completed = String(completed);
    syncTaskCardPresentation(card);
  }

  if (options.preserveModal && document.getElementById('taskModal')?.style.display !== 'none') {
    renderOpenTaskSubtasks();
  }
}

function renderOpenTaskSubtasks() {
  if (!currentTaskId) {
    renderModalSubtasks(null);
    return;
  }

  const currentCard = document.querySelector(`.task-card[data-task-id="${currentTaskId}"]`);
  renderModalSubtasks({
    id: currentTaskId,
    parentTaskId: currentCard?.dataset.parentTaskId ? parseInt(currentCard.dataset.parentTaskId, 10) : null
  });
}

function renderModalSubtasks(task) {
  const field = document.getElementById('modalSubtasksField');
  const list = document.getElementById('modalSubtasksList');
  if (!field || !list) {
    return;
  }

  if (!task || task.parentTaskId) {
    field.style.display = 'none';
    list.innerHTML = '';
    resetModalAdoptArea(false);
    resetModalSubtaskAddRow();
    return;
  }

  const subtasks = [...document.querySelectorAll(`.task-card[data-parent-task-id="${task.id}"]`)];
  field.style.display = '';
  list.innerHTML = '';
  resetModalAdoptArea(true);
  resetModalSubtaskAddRow();

  subtasks.forEach(card => {
    const item = document.createElement('div');
    item.className = 'modal-subtask-item';
    item.classList.toggle('is-checked', card.dataset.completed === 'true');

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'modal-subtask-toggle';
    toggle.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    applyModalSubtaskToggleVisual(toggle, card.dataset.completed === 'true');

    toggle.addEventListener('click', event => {
      const nextCompleted = !toggle.classList.contains('is-checked');
      item.classList.toggle('is-checked', nextCompleted);
      applyModalSubtaskToggleVisual(toggle, nextCompleted);
      event.currentTarget.disabled = true;
      updateTaskCompletion(parseInt(card.dataset.taskId, 10), nextCompleted, { preserveModal: true })
        .catch(() => {
          item.classList.toggle('is-checked', !nextCompleted);
          applyModalSubtaskToggleVisual(toggle, !nextCompleted);
        })
        .finally(() => {
          event.currentTarget.disabled = false;
        });
    });

    const title = document.createElement('span');
    title.className = 'modal-subtask-title';
    title.textContent = card.querySelector('.task-title')?.textContent?.trim() || 'Subtarea';

    const detach = document.createElement('button');
    detach.type = 'button';
    detach.className = 'modal-subtask-detach';
    detach.title = 'Desvincular subtarea';
    detach.setAttribute('aria-label', 'Desvincular subtarea');
    detach.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    detach.addEventListener('click', event => {
      event.stopPropagation();
      detachSubtaskFromModal(parseInt(card.dataset.taskId, 10));
    });

    item.append(toggle, title, detach);
    list.appendChild(item);
  });
}

function applyModalSubtaskToggleVisual(toggle, completed) {
  toggle.classList.toggle('is-checked', completed);
  toggle.title = completed ? 'Marcar subtarea como pendiente' : 'Marcar subtarea como completada';
  toggle.setAttribute('aria-label', toggle.title);
}

function findDirectSubtaskCards(taskId) {
  const parentCard = document.querySelector(`.task-card[data-task-id="${taskId}"]`);
  return parentCard ? getDirectSubtaskElements(parentCard) : [];
}

/* ── Subtask creation from modal ─────────────────────────────────────────────── */
function bindModalSubtaskAddInput() {
  const input = document.getElementById('modalSubtaskAddInput');
  if (!input) {
    return;
  }

  input.addEventListener('input', () => setModalSubtaskAddFeedback(''));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitModalSubtaskAdd(input);
    }
  });
}

function resetModalSubtaskAddRow() {
  const input = document.getElementById('modalSubtaskAddInput');
  if (input) {
    input.value = '';
  }
  setModalSubtaskAddFeedback('');
}

function setModalSubtaskAddFeedback(message) {
  const feedback = document.getElementById('modalSubtaskAddFeedback');
  if (feedback) {
    feedback.textContent = message;
  }
}

function submitModalSubtaskAdd(input) {
  const title = input.value.trim();
  if (!title || !currentTaskId) {
    return;
  }

  const normalizedTitle = normalizeQuickAddTitle(title);
  if (!normalizedTitle) {
    setModalSubtaskAddFeedback('Escribe un título para la subtarea.');
    return;
  }

  if (!currentLabelId && !QUICK_LABEL_PATTERN.test(title)) {
    setModalSubtaskAddFeedback('Añade una #etiqueta o crea la subtarea desde una tarea con etiqueta.');
    return;
  }

  const parentTaskId = currentTaskId;
  const columnId = currentTaskColumnId;

  setModalSubtaskAddFeedback('');
  submitModalSubtask(input, title, normalizedTitle, parentTaskId, columnId, currentLabelId);
}

function submitModalSubtask(input, title, normalizedTitle, parentTaskId, columnId, labelId) {
  input.disabled = true;
  api('POST', '/api/tasks/quick', { title, columnId, labelId })
    .then(task => api('PUT', `/api/tasks/${task.id}`, {
      title: normalizedTitle,
      notes: null,
      dueDate: null,
      labelId,
      columnId,
      parentTaskId
    }))
    .then(updatedTask => {
      insertNewSubtaskCard(updatedTask, parentTaskId);
      renderModalSubtasks({ id: parentTaskId });
      input.value = '';
      input.focus();
    })
    .catch(async error => {
      if (!labelId && error.status === 404) {
        const newLabelId = await promptCreateMissingLabel(title, window.KANDO.activeBoardId);
        if (newLabelId) {
          submitModalSubtask(input, title, normalizedTitle, parentTaskId, columnId, newLabelId);
          return;
        }
      }
      setModalSubtaskAddFeedback(await extractApiErrorMessage(error, 'No he podido crear la subtarea.'));
    })
    .finally(() => { input.disabled = false; });
}

function insertNewSubtaskCard(task, parentTaskId) {
  const parentCard = document.querySelector(`.task-card[data-task-id="${parentTaskId}"]`);
  const list = parentCard?.closest('.task-list');
  if (!parentCard || !list) {
    return;
  }

  const card = buildTaskCardElement(task);
  moveCardAfterSubtree(card, parentCard, list);
  bindTaskCardInteractions();
  card.classList.add('task-card-new');
  card.addEventListener('animationend', () => card.classList.remove('task-card-new'), { once: true });
}

/* ── Subtask adopt / detach from modal ──────────────────────────────────────── */

function bindModalAdoptArea() {
  const toggleBtn = document.getElementById('modalAdoptToggle');
  const picker    = document.getElementById('modalAdoptPicker');
  const input     = document.getElementById('modalAdoptInput');
  if (!toggleBtn || !picker || !input) {
    return;
  }
  toggleBtn.addEventListener('click', () => {
    const open = picker.style.display !== 'none';
    picker.style.display = open ? 'none' : '';
    if (!open) {
      positionAdoptPicker();
      input.value = '';
      renderModalAdoptResults('');
      setTimeout(() => input.focus(), 50);
    }
  });
  input.addEventListener('input', () => renderModalAdoptResults(input.value.trim().toLowerCase()));
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      picker.style.display = 'none';
      toggleBtn.focus();
    }
  });
}

function positionAdoptPicker() {
  const picker = document.getElementById('modalAdoptPicker');
  if (!picker) {
    return;
  }
  setTimeout(() => picker.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
}

function resetModalAdoptArea(visible) {
  const wrap   = document.getElementById('modalAdoptWrap');
  const picker = document.getElementById('modalAdoptPicker');
  const input  = document.getElementById('modalAdoptInput');
  if (wrap)   wrap.style.display   = visible ? '' : 'none';
  if (picker) picker.style.display = 'none';
  if (input)  input.value          = '';
}

function renderModalAdoptResults(searchTerm) {
  const container = document.getElementById('modalAdoptResults');
  if (!container) {
    return;
  }
  const options = collectParentOptions()
    .filter(o => !searchTerm || o.title.toLowerCase().includes(searchTerm))
    .sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }))
    .slice(0, 10);

  container.innerHTML = '';
  if (!options.length) {
    const empty = document.createElement('p');
    empty.className = 'modal-adopt-empty';
    empty.textContent = searchTerm ? 'Sin coincidencias.' : 'No hay tareas disponibles con la misma etiqueta.';
    container.appendChild(empty);
    return;
  }
  options.forEach(opt => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'modal-adopt-item';
    btn.textContent = opt.title;
    btn.addEventListener('click', () => adoptTaskAsSubtask(opt.id));
    container.appendChild(btn);
  });
}

async function detachSubtaskFromModal(childTaskId) {
  try {
    const task = await api('GET', `/api/tasks/${childTaskId}`);
    await api('PUT', `/api/tasks/${childTaskId}`, {
      title:        task.title,
      notes:        task.notes || '',
      dueDate:      task.dueDate || null,
      labelId:      task.primaryLabel?.id || null,
      columnId:     task.columnId,
      parentTaskId: null
    });
    const childCard  = document.querySelector(`.task-card[data-task-id="${childTaskId}"]`);
    const parentCard = document.querySelector(`.task-card[data-task-id="${currentTaskId}"]`);
    if (childCard && parentCard) {
      const remainingChildren = [...document.querySelectorAll(`.task-card[data-parent-task-id="${currentTaskId}"]`)]
        .filter(c => c !== childCard);
      setTaskAsRoot(childCard, childCard.dataset.columnId);
      const insertAfter = remainingChildren.length
        ? remainingChildren[remainingChildren.length - 1]
        : parentCard;
      insertAfter.after(childCard);
    } else if (childCard) {
      setTaskAsRoot(childCard, childCard.dataset.columnId);
    }
    renderModalSubtasks({ id: currentTaskId, parentTaskId: null });
  } catch (err) {
    showAlertModal(await extractApiErrorMessage(err, 'No se pudo desvincular la subtarea.'));
  }
}

async function adoptTaskAsSubtask(childTaskId) {
  try {
    const task = await api('GET', `/api/tasks/${childTaskId}`);
    await api('PUT', `/api/tasks/${childTaskId}`, {
      title:        task.title,
      notes:        task.notes || '',
      dueDate:      task.dueDate || null,
      labelId:      task.primaryLabel?.id || null,
      columnId:     task.columnId,
      parentTaskId: currentTaskId
    });
    const childCard  = document.querySelector(`.task-card[data-task-id="${childTaskId}"]`);
    const parentCard = document.querySelector(`.task-card[data-task-id="${currentTaskId}"]`);
    if (childCard && parentCard) {
      const parentList = parentCard.closest('.task-list');
      moveCardAfterSubtree(childCard, parentCard, parentList);
      setTaskAsSubtask(childCard, currentTaskId, parentCard.dataset.columnId);
    }
    document.getElementById('modalAdoptPicker').style.display = 'none';
    renderModalSubtasks({ id: currentTaskId, parentTaskId: null });
  } catch (err) {
    showAlertModal(await extractApiErrorMessage(err, 'No se pudo vincular la tarea como subtarea.'));
  }
}

async function extractApiErrorMessage(error, fallbackMessage) {
  if (!(error instanceof Response)) {
    return fallbackMessage;
  }

  const contentType = error.headers.get('content-type') || '';

  try {
    if (contentType.includes('application/json')) {
      const payload = await error.json();
      if (typeof payload?.message === 'string' && payload.message.trim()) {
        return payload.message.trim();
      }
    } else {
      const text = await error.text();
      if (text.trim() && !text.trim().startsWith('<')) {
        return text.trim();
      }
    }
  } catch (_ignored) {
    return fallbackMessage;
  }

  return fallbackMessage;
}

function api(method, url, body) {
  const options = {
    method,
    headers: { 'Content-Type': 'application/json' }
  };

  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }

  const send = () => fetch(url, options).then(async response => {
    if (!response.ok) {
      return Promise.reject(response);
    }

    if (response.status === 204) {
      return null;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await response.text();
      return text.trim() ? text : null;
    }

    const text = await response.text();
    return text.trim() ? JSON.parse(text) : null;
  });

  return method === 'GET' ? send() : withBoardSync(send);
}

/* ── Profile dropdown ────────────────────────────────────────────────────── */
function bindProfileDropdown() {
  const btn = document.getElementById('profileAvatarBtn');
  const dropdown = document.getElementById('profileDropdown');
  if (!btn || !dropdown) return;

  btn.addEventListener('click', e => {
    e.stopPropagation();
    const open = dropdown.style.display !== 'none';
    dropdown.style.display = open ? 'none' : 'block';
  });

  document.addEventListener('click', e => {
    if (!document.getElementById('profileMenuWrap')?.contains(e.target)) {
      dropdown.style.display = 'none';
    }
  });
}

function closeProfileDropdown() {
  document.getElementById('profileDropdown').style.display = 'none';
}

/* ── Color picker (shared for labels & profile) ──────────────────────────── */
const LABEL_PRESET_COLORS = [
  '#f38ba8', '#eba0ac', '#fab387', '#f9e2af', '#a6e3a1',
  '#94e2d5', '#89dceb', '#74c7ec', '#89b4fa', '#b4befe',
  '#cba6f7', '#f5c2e7', '#f2cdcd', '#cdd6f4', '#bac2de',
  '#a6adc8', '#6c7086', '#585b70', '#45475a', '#313244'
];
const CUSTOM_COLORS_KEY = 'kando_custom_colors';

function loadCustomColors() {
  try { return JSON.parse(localStorage.getItem(CUSTOM_COLORS_KEY) || '[]'); }
  catch (_) { return []; }
}
function saveCustomColorsStore(colors) {
  localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(colors));
}

let activeBoardPickerBtn = null;

function closeBoardColorPickers() {
  document.querySelectorAll('.color-picker-panel').forEach(p => p.remove());
  activeBoardPickerBtn = null;
}

function openBoardColorPicker(btn, onSelect) {
  if (activeBoardPickerBtn === btn) { closeBoardColorPickers(); return; }
  closeBoardColorPickers();
  activeBoardPickerBtn = btn;

  const panel = document.createElement('div');
  panel.className = 'color-picker-panel';
  const swatches = document.createElement('div');
  swatches.className = 'color-swatches';

  LABEL_PRESET_COLORS.forEach(color => {
    const s = document.createElement('button');
    s.type = 'button'; s.className = 'color-swatch';
    s.style.background = color; s.title = color;
    s.addEventListener('click', () => { onSelect(color); closeBoardColorPickers(); });
    swatches.appendChild(s);
  });

  loadCustomColors().forEach(color => {
    const w = document.createElement('div');
    w.className = 'color-swatch-custom';
    const s = document.createElement('button');
    s.type = 'button'; s.className = 'color-swatch';
    s.style.background = color; s.title = color;
    s.addEventListener('click', () => { onSelect(color); closeBoardColorPickers(); });
    const d = document.createElement('button');
    d.type = 'button'; d.className = 'color-swatch-del'; d.title = 'Quitar'; d.textContent = '×';
    d.addEventListener('click', e => {
      e.stopPropagation();
      saveCustomColorsStore(loadCustomColors().filter(c => c !== color));
      w.remove();
    });
    w.append(s, d); swatches.appendChild(w);
  });

  const addBtn = document.createElement('button');
  addBtn.type = 'button'; addBtn.className = 'color-swatch color-swatch-add'; addBtn.textContent = '+';
  const ci = document.createElement('input');
  ci.type = 'color';
  ci.style.cssText = 'position:absolute;width:0;height:0;opacity:0;pointer-events:none';
  ci.addEventListener('change', () => {
    const color = ci.value;
    const customs = loadCustomColors();
    if (!customs.includes(color)) { customs.push(color); saveCustomColorsStore(customs); }
    onSelect(color); closeBoardColorPickers();
  });
  addBtn.addEventListener('click', () => ci.click());
  swatches.appendChild(addBtn);
  panel.appendChild(swatches); panel.appendChild(ci);
  document.body.appendChild(panel);

  const rect = btn.getBoundingClientRect();
  panel.style.top = (rect.bottom + window.scrollY + 6) + 'px';
  panel.style.left = Math.min(rect.left + window.scrollX, window.innerWidth - panel.offsetWidth - 12) + 'px';

  setTimeout(() => {
    document.addEventListener('click', function h(e) {
      if (!panel.contains(e.target) && e.target !== btn) { closeBoardColorPickers(); document.removeEventListener('click', h); }
    });
  }, 0);
}

/* ── Labels modal ────────────────────────────────────────────────────────── */
function openLabelsModal() {
  renderLabelsModal();
  document.getElementById('labelsModal').style.display = 'flex';
}

function closeLabelsModal() {
  closeBoardColorPickers();
  refreshBoardLabelUi();
  document.getElementById('labelsModal').style.display = 'none';
}

function closeLabelsModalOutside(event) {
  if (event.target === document.getElementById('labelsModal')) closeLabelsModal();
}

function renderLabelsModal() {
  const grid = document.getElementById('labelsModalGrid');
  grid.innerHTML = '';

  window.KANDO.labels.forEach(lbl => {
    grid.appendChild(buildLabelRow(lbl));
  });

  grid.appendChild(buildNewLabelRow());
}

function buildLabelRow(lbl) {
  const row = document.createElement('div');
  row.className = 'label-row card';
  row.dataset.labelId = lbl.id;

  const colorBtn = document.createElement('button');
  colorBtn.type = 'button'; colorBtn.className = 'label-color-btn';
  colorBtn.style.background = lbl.color; colorBtn.dataset.color = lbl.color;
  colorBtn.title = 'Cambiar color';

  const nameInput = document.createElement('input');
  nameInput.className = 'label-name-input'; nameInput.value = lbl.name; nameInput.setAttribute('aria-label', 'Nombre de la etiqueta');
  nameInput.maxLength = 64; nameInput.dataset.saved = lbl.name;

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button'; deleteBtn.className = 'label-delete-btn';
  deleteBtn.title = 'Eliminar etiqueta';
  deleteBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1.5 14a2 2 0 0 1-2 1.5H8.5a2 2 0 0 1-2-1.5L5 6"/><path d="M10 11v5M14 11v5"/></svg>';

  colorBtn.addEventListener('click', () => {
    openBoardColorPicker(colorBtn, color => {
      colorBtn.style.background = color; colorBtn.dataset.color = color;
      saveLabelInline(lbl.id, nameInput.value.trim() || nameInput.dataset.saved, color);
      const found = window.KANDO.labels.find(l => l.id === lbl.id);
      if (found) found.color = color;
      refreshBoardLabelUi();
    });
  });

  nameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); }
    if (e.key === 'Escape') { nameInput.value = nameInput.dataset.saved; nameInput.blur(); }
  });
  nameInput.addEventListener('blur', () => {
    const name = nameInput.value.trim();
    if (!name) { nameInput.value = nameInput.dataset.saved; return; }
    if (name === nameInput.dataset.saved) return;
    saveLabelInline(lbl.id, name, colorBtn.dataset.color);
    nameInput.dataset.saved = name;
    const found = window.KANDO.labels.find(l => l.id === lbl.id);
    if (found) found.name = name;
    refreshBoardLabelUi();
  });

  deleteBtn.addEventListener('click', () => {
    showConfirmModal('Eliminar etiqueta', '¿Eliminar esta etiqueta? Se quitará de todas las tareas.')
      .then(confirmed => {
        if (!confirmed) return;
        api('DELETE', `/api/labels/${lbl.id}`)
          .then(() => {
            window.KANDO.labels = window.KANDO.labels.filter(l => l.id !== lbl.id);
            row.remove();
            refreshBoardLabelUi();
          })
          .catch(() => showAlertModal('Error al eliminar la etiqueta'));
      });
  });

  row.append(colorBtn, nameInput, deleteBtn);
  return row;
}

function buildNewLabelRow() {
  const row = document.createElement('div');
  row.className = 'label-row label-row-new card';

  const colorBtn = document.createElement('button');
  colorBtn.type = 'button'; colorBtn.className = 'label-color-btn';
  colorBtn.style.background = DEFAULT_LABEL_COLOR;
  colorBtn.dataset.color = DEFAULT_LABEL_COLOR;
  colorBtn.title = 'Elegir color';

  const nameInput = document.createElement('input');
  nameInput.className = 'label-name-input'; nameInput.placeholder = 'Nueva etiqueta…'; nameInput.maxLength = 64;

  colorBtn.addEventListener('click', () => {
    openBoardColorPicker(colorBtn, color => {
      colorBtn.style.background = color; colorBtn.dataset.color = color;
    });
  });

  nameInput.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) { nameInput.focus(); return; }
    api('POST', '/api/labels', { name, color: colorBtn.dataset.color, boardId: window.KANDO.activeBoardId })
      .then(newLabel => {
        window.KANDO.labels.push(newLabel);
        row.before(buildLabelRow(newLabel));
        nameInput.value = '';
        colorBtn.style.background = DEFAULT_LABEL_COLOR;
        colorBtn.dataset.color = DEFAULT_LABEL_COLOR;
        refreshBoardLabelUi();
        nameInput.focus();
      })
      .catch(async err => showAlertModal(await extractApiErrorMessage(err, 'Error al crear la etiqueta')));
  });

  row.append(colorBtn, nameInput);
  return row;
}

function saveLabelInline(id, name, color) {
  api('PUT', `/api/labels/${id}`, { name, color })
    .catch(async err => showAlertModal(await extractApiErrorMessage(err, 'Error al guardar la etiqueta')));
}

function refreshBoardLabelUi() {
  const labelIds = new Set((window.KANDO.labels || []).map(label => String(label.id)));
  document.querySelectorAll('.task-card[data-task-id]').forEach(card => {
    if (card.dataset.labelId && !labelIds.has(card.dataset.labelId)) {
      delete card.dataset.labelId;
    }
    syncTaskCardPresentation(card);
  });

  if (currentLabelId && !labelIds.has(String(currentLabelId))) {
    currentLabelId = null;
  }

  if (document.getElementById('taskModal')?.style.display !== 'none') {
    renderLabelPicker();
    renderParentPicker();
    renderOpenTaskSubtasks();
  }

  syncBoardLabelFilterText();
  renderBoardLabelFilterOptions();
  applyBoardFilters();
}

/* ── Profile modal ───────────────────────────────────────────────────────── */
let profileAvatarColor = '#cba6f7';

function openProfileModal() {
  const u = window.KANDO.user;
  profileAvatarColor = u.avatarColor || '#cba6f7';

  document.getElementById('profileDisplayName').value = u.displayName || '';
  document.getElementById('profileUsername').value = u.username || '';
  document.getElementById('profileEmail').value = u.email || '';
  document.getElementById('profileCurrentPwd').value = '';
  document.getElementById('profileNewPwd').value = '';
  document.getElementById('profileConfirmPwd').value = '';
  document.getElementById('profileUsernameHelp').textContent = '';
  document.getElementById('profileSaveMsg').textContent = '';
  document.getElementById('pwdStrength').style.display = 'none';

  updateProfileAvatarPreview();
  bindProfileModalEvents();
  document.getElementById('profileModal').style.display = 'flex';
  setTimeout(() => document.getElementById('profileDisplayName').focus(), 50);
}

function closeProfileModal() {
  closeBoardColorPickers();
  document.getElementById('profileModal').style.display = 'none';
}

function closeProfileModalOutside(event) {
  if (event.target === document.getElementById('profileModal')) closeProfileModal();
}

function updateProfileAvatarPreview() {
  const preview = document.getElementById('profileAvatarPreview');
  const initials = document.getElementById('profileAvatarInitials');
  if (!preview || !initials) return;
  preview.style.background = profileAvatarColor;
  const nameVal = document.getElementById('profileDisplayName')?.value.trim()
    || document.getElementById('profileUsername')?.value.trim() || '?';
  initials.textContent = nameVal.charAt(0).toUpperCase();
}

let profileModalBound = false;
function bindProfileModalEvents() {
  if (profileModalBound) return;
  profileModalBound = true;

  document.getElementById('profileAvatarPreview').addEventListener('click', () => {
    openBoardColorPicker(document.getElementById('profileAvatarPreview'), color => {
      profileAvatarColor = color;
      updateProfileAvatarPreview();
    });
  });

  document.getElementById('profileDisplayName').addEventListener('input', updateProfileAvatarPreview);

  document.getElementById('profileNewPwd').addEventListener('input', () => {
    const pwd = document.getElementById('profileNewPwd').value;
    const block = document.getElementById('pwdStrength');
    block.style.display = pwd ? 'flex' : 'none';
    setPwdReq('pwdLen',   pwd.length >= 8);
    setPwdReq('pwdUpper', /[A-Z]/.test(pwd));
    setPwdReq('pwdLower', /[a-z]/.test(pwd));
    setPwdReq('pwdDigit', /[0-9]/.test(pwd));
  });

  let usernameCheckTimer = null;
  document.getElementById('profileUsername').addEventListener('input', () => {
    clearTimeout(usernameCheckTimer);
    const val = document.getElementById('profileUsername').value.trim();
    const help = document.getElementById('profileUsernameHelp');
    if (!val || val === window.KANDO.user.username) { help.textContent = ''; help.className = 'field-help'; return; }
    usernameCheckTimer = setTimeout(() => {
      fetch(`/api/profile/check-username?username=${encodeURIComponent(val)}`)
        .then(r => r.json())
        .then(({ available }) => {
          help.textContent = available ? '✓ Disponible' : '✗ Ya está en uso';
          help.className = available ? 'field-help field-help-ok' : 'field-help field-help-error';
        })
        .catch(() => {});
    }, 400);
  });
}

function setPwdReq(id, ok) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.toggle('pwd-req-ok', ok);
  el.classList.toggle('pwd-req-fail', !ok);
}

function saveProfile() {
  const displayName = document.getElementById('profileDisplayName').value.trim();
  const username    = document.getElementById('profileUsername').value.trim();
  const email       = document.getElementById('profileEmail').value.trim();
  const currentPwd  = document.getElementById('profileCurrentPwd').value;
  const newPwd      = document.getElementById('profileNewPwd').value;
  const confirmPwd  = document.getElementById('profileConfirmPwd').value;
  const msgEl       = document.getElementById('profileSaveMsg');

  if (!username) { msgEl.textContent = 'El login no puede estar vacío.'; msgEl.className = 'profile-save-msg error'; return; }

  if (newPwd) {
    if (!currentPwd) { msgEl.textContent = 'Introduce la contraseña actual para cambiarla.'; msgEl.className = 'profile-save-msg error'; return; }
    if (newPwd !== confirmPwd) { msgEl.textContent = 'Las contraseñas nuevas no coinciden.'; msgEl.className = 'profile-save-msg error'; return; }
    if (newPwd.length < 8 || !/[A-Z]/.test(newPwd) || !/[a-z]/.test(newPwd) || !/[0-9]/.test(newPwd)) {
      msgEl.textContent = 'La contraseña no cumple los requisitos de seguridad.'; msgEl.className = 'profile-save-msg error'; return;
    }
  }

  const payload = { displayName, username, email, avatarColor: profileAvatarColor };
  if (newPwd) { payload.currentPassword = currentPwd; payload.newPassword = newPwd; }

  api('PUT', '/api/profile', payload)
    .then(data => {
      window.KANDO.user = {
        username: data.username, displayName: data.displayName,
        email: data.email, avatarColor: data.avatarColor, initials: data.initials
      };
      updateNavbarAvatar(data);
      if (data.usernameChanged) {
        closeProfileModal();
        showAlertModal('Login actualizado. Vuelve a iniciar sesión.');
        window.location.href = '/login';
      } else {
        msgEl.textContent = 'Guardado.'; msgEl.className = 'profile-save-msg ok';
        setTimeout(() => closeProfileModal(), 900);
      }
    })
    .catch(async err => {
      msgEl.textContent = await extractApiErrorMessage(err, 'Error al guardar el perfil.');
      msgEl.className = 'profile-save-msg error';
    });
}

function updateNavbarAvatar(data) {
  const btn = document.getElementById('profileAvatarBtn');
  if (!btn) return;
  btn.style.background = data.avatarColor;
  const span = btn.querySelector('span');
  if (span) span.textContent = data.initials;
  const nameEl = document.querySelector('.profile-dropdown-header strong');
  if (nameEl) nameEl.textContent = data.displayName || data.username;
  const emailEl = document.querySelector('.profile-email');
  if (emailEl) emailEl.textContent = data.email || '';
}

function openVersionModal() {
  document.getElementById('versionModal').style.display = 'flex';
}
function closeVersionModal() {
  document.getElementById('versionModal').style.display = 'none';
}
function closeVersionModalOutside(event) {
  if (event.target === document.getElementById('versionModal')) closeVersionModal();
}
