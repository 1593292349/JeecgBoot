import { computed, nextTick, onUnmounted, unref, watch, watchEffect } from 'vue';
import { router } from '/@/router';
import { useRoute } from 'vue-router';
import { createLocalStorage } from '/@/utils/cache';
import { useTableContext } from './useTableContext';
import { useMessage } from '/@/hooks/web/useMessage';

/**
 * 列表配置缓存
 */
export function useColumnsCache(opt, setColumns) {
  let isInit = false;
  const table = useTableContext();
  const $ls = createLocalStorage();
  const { createMessage: $message } = useMessage();
  const route = useRoute();
  // 列表配置缓存key
  const cacheKey = computed(() => {
    // 代码逻辑说明: 【QQYUN-8367】online报表配置列展示保存，影响到其他页面的table字段的显示隐藏（开发环境热更新会有此问题，生产环境无问题）
    const path = route.path;
    let key = path.replace(/[\/\\]/g, '_');
    let cacheKey = table.getBindValues.value.tableSetting?.cacheKey;
    if (cacheKey) {
      key += ':' + cacheKey;
    }
    return 'columnCache:' + key;
  });

  // 列设置选项初始化完成后（plainOptions 就绪）再恢复缓存，保证与列设置面板数据一致
  watchEffect(() => {
    if (opt.plainOptions.value.length) {
      init();
    }
  });

  async function init() {
    if (isInit) {
      return;
    }
    isInit = true;
    let columnCache = $ls.get(cacheKey.value);
    if (columnCache && columnCache.checkedList) {
      const { checkedList, sortedList, sortableOrder, checkIndex } = columnCache;
      await nextTick();
      // checkbox的排序缓存
      opt.sortableOrder.value = sortableOrder;
      // checkbox的选中缓存
      opt.state.checkedList = checkedList;
      // tableColumn的排序缓存
      opt.plainSortOptions.value.sort((prev, next) => {
        return sortedList.indexOf(prev.value) - sortedList.indexOf(next.value);
      });
      // 重新排序tableColumn
      checkedList.sort((prev, next) => sortedList.indexOf(prev) - sortedList.indexOf(next));
      // 是否显示行号列
      if (checkIndex) {
        table.setProps({ showIndexColumn: true });
      }
      // 统一重建列：显示状态（defaultHidden）+ 固定 + 列宽（基于列设置选项，与面板数据保持一致）
      await nextTick();
      await restoreFixedAndWidths(columnCache);
    } else if (columnCache && columnCache.columnWidths) {
      // 仅缓存了列宽时，恢复列宽
      await nextTick();
      await restoreFixedAndWidths(columnCache);
    }
  }

  /**
   * 基于列设置选项重建列：显示状态、固定、列宽（选项为数据源，同步应用到表格列）
   */
  async function restoreFixedAndWidths(columnCache) {
    const { fixedColumns, columnWidths = {}, checkedList } = columnCache;
    const hasChecked = Array.isArray(checkedList);
    // 固定列快照：记录过的列以快照为准（含显式“取消固定”）；未记录的列保留列定义默认，避免误清除代码级 fixed
    const hasFixed = Array.isArray(fixedColumns);
    if (!hasChecked && !hasFixed && !Object.keys(columnWidths).length) {
      return;
    }
    const options = unref(opt.plainOptions);
    let changed = false;
    const columns = options.map((item) => {
      const key = item.key || item.dataIndex;
      const next = { ...item };
      // 显示状态（不在勾选列表的列默认隐藏；选项 value 与勾选值同为 dataIndex || title）
      if (hasChecked) {
        const hidden = !checkedList.includes(next.value);
        if (next.defaultHidden !== hidden) {
          next.defaultHidden = hidden;
          changed = true;
        }
      }
      // 固定状态（快照记录过的列以缓存为准；未记录的列保留列定义 fixed，避免历史缓存误清除代码级固定）
      if (hasFixed) {
        const fixedCol = fixedColumns.find((fc) => fc.key === key);
        if (fixedCol) {
          const fixed = fixedCol.fixed;
          if ((next.fixed ?? undefined) !== fixed) {
            next.fixed = fixed;
            if (fixed && !next.width) {
              next.width = 100;
            }
            changed = true;
          }
        }
      }
      // 列宽
      const width = columnWidths[key as string];
      if (typeof width === 'number' && next.width !== width) {
        next.width = width;
        changed = true;
      }
      // 同步列设置选项（仅固定状态；列设置面板不展示宽度，宽度不在此同步）
      item.fixed = next.fixed;
      return next;
    });
    if (changed) {
      setColumns(columns);
      // 恢复属于程序设置，重置列宽基线，避免自动保存把恢复值再次写回缓存
      await nextTick();
      lastWidthSnapshot = table.getColumns().map((column) => `${column.key || column.dataIndex}:${column.width}`).join('|');
      widthDirty = false;
    }
  }

  /**
   * 列宽持久化：仅保存用户拖拽的列宽，表格自动布局等引起的宽度变化不落缓存
   */
  let widthDirty = false;
  let lastWidthSnapshot = '';
  /** 拖拽列宽前的宽度基线（mousedown 在列宽手柄上时记录） */
  let dragBaseline: Record<string, number> | null = null;
  watch(
    () => table.getColumns().map((column) => `${column.key || column.dataIndex}:${column.width}`).join('|'),
    (snapshot) => {
      if (lastWidthSnapshot && snapshot !== lastWidthSnapshot) {
        widthDirty = true;
      }
      lastWidthSnapshot = snapshot;
    },
    { immediate: true }
  );

  /** 拖拽列宽开始：记录宽度基线 */
  function handleDocumentMouseDown(e: MouseEvent) {
    const isResizeHandle = !!(e.target as HTMLElement)?.closest?.('.ant-table-resize-handle');
    dragBaseline = isResizeHandle ? getColumnWidths() : null;
  }

  /** 列宽拖拽结束：只保存被拖拽的列宽（非拖拽引起的变化丢弃） */
  function handleDocumentMouseUp() {
    // 任何 mouseup 都先清空拖拽基线，避免基线残留被后续非拖拽变化误用
    const baseline = dragBaseline;
    dragBaseline = null;
    if (!widthDirty) {
      return;
    }
    widthDirty = false;
    // 仅在拖拽列宽结束时保存（点击手柄未拖动、表格自动布局等变化不落缓存）
    if (!baseline || !document.querySelector('.ant-table-resize-handle.dragging')) {
      return;
    }
    const current = getColumnWidths();
    const changedKeys = Object.keys(current).filter((key) => current[key] !== baseline[key]);
    if (changedKeys.length) {
      saveColumnWidths(changedKeys);
    }
  }

  document.addEventListener('mousedown', handleDocumentMouseDown, true);
  document.addEventListener('mouseup', handleDocumentMouseUp, true);
  window.addEventListener('pagehide', handleDocumentMouseUp);

  onUnmounted(() => {
    document.removeEventListener('mousedown', handleDocumentMouseDown, true);
    document.removeEventListener('mouseup', handleDocumentMouseUp, true);
    window.removeEventListener('pagehide', handleDocumentMouseUp);
  });

  /** 获取各列当前宽度（以表格当前列状态为准） */
  function getColumnWidths() {
    const columnWidths: Record<string, number> = {};
    table.getColumns({ ignoreIndex: true, ignoreAction: true, ignoreAuth: true, ignoreIfShow: true }).forEach((column) => {
      const key = column.key || column.dataIndex;
      if (key && typeof column.width === 'number') {
        columnWidths[key] = column.width;
      }
    });
    return columnWidths;
  }

  /** 保存列宽到缓存（指定列时增量合并，避免覆盖其他列的缓存宽度） */
  function saveColumnWidths(keys: string[]) {
    const cache = $ls.get(cacheKey.value) || {};
    const current = getColumnWidths();
    const columnWidths = { ...(cache.columnWidths || {}) };
    keys.forEach((key) => {
      if (typeof current[key] === 'number') {
        columnWidths[key] = current[key];
      }
    });
    $ls.set(cacheKey.value, { ...cache, columnWidths });
  }

  // 判断列固定状态
  const fixedReg = /^(true|left|right)$/;

  /** 获取固定列状态（以列设置选项为数据源，restore 时已同步；显式取消固定也记录，供 restore 清除列定义默认 fixed） */
  function getFixedColumns() {
    let fixedColumns: any[] = [];
    const columns = opt.plainOptions.value;
    for (const column of columns) {
      if (fixedReg.test((column.fixed ?? '').toString())) {
        fixedColumns.push({
          key: column.key || column.dataIndex,
          fixed: column.fixed === true ? 'left' : column.fixed,
        });
      } else if (column.fixed === false) {
        fixedColumns.push({
          key: column.key || column.dataIndex,
          fixed: false,
        });
      }
    }
    return fixedColumns;
  }

  /** 保存列配置 */
  function saveSetting() {
    const { checkedList } = opt.state;
    // 代码逻辑说明: 【TV360X-105】列展示设置问题[重置之后保存的顺序还是上次的]
    let sortedList = [];
    if (opt.restAfterOptions.value) {
      sortedList = opt.restAfterOptions.value.map((item) => item.value);
    } else {
      sortedList = unref(opt.plainSortOptions).map((item) => item.value);
    }
    // 列宽（沿用拖拽时已写入缓存的列宽，避免把表格自动布局宽度当作配置保存）
    const columnWidths = $ls.get(cacheKey.value)?.columnWidths || {};
    $ls.set(cacheKey.value, {
      // 保存的列
      checkedList,
      // 排序后的列
      sortedList,
      // 是否显示行号列
      checkIndex: unref(opt.checkIndex),
      // checkbox原始排序
      sortableOrder: unref(opt.sortableOrder),
      // 固定列
      fixedColumns: getFixedColumns(),
      // 列宽
      columnWidths,
    });
    $message.success('保存成功');
    // 保存之后直接关闭
    opt.popoverVisible.value = false;
  }

  /** 重置（删除）列配置 */
  async function resetSetting() {
    // 重置固定列
    await resetFixedColumn();
    $ls.remove(cacheKey.value);
    $message.success('重置成功');
  }

  /** 重置固定列：列已由 reset 恢复为列定义（getCacheColumns），这里只同步列设置选项的固定状态，不能取消固定 */
  async function resetFixedColumn() {
    await nextTick();
    const columns = table.getColumns({ ignoreIndex: true, ignoreAction: true, ignoreAuth: true, ignoreIfShow: true });
    opt.plainOptions.value.forEach((item) => {
      const findItem = columns.find((col) => (col.key || col.dataIndex) === (item.key || item.dataIndex));
      if (findItem) {
        item.fixed = findItem.fixed;
      }
    });
  }

  return {
    saveSetting,
    resetSetting,
    getCache: () => $ls.get(cacheKey.value),
  };
}