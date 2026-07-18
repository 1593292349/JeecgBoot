<template>
	<BasicModal
		v-slot="{ containerSize: { height } }"
		v-bind="$attrs"
		:title="title"
		:width="860"
		:height="600"
		@register="registerModal"
		@ok="handleOk"
		@visible-change="handleVisibleChange"
		okText="确定"
		cancelText="取消"
		destroyOnClose
	>
		<div :style="{ height: `${height}px` }" class="dept-select-body">
			<!--左侧部门树（带搜索）-->
			<div class="dept-tree-panel">
				<div class="tree-header">
					<a-dropdown v-if="multiple" :trigger="['click']">
						<a-button>
							操作
							<DownOutlined />
						</a-button>
						<template #overlay>
							<a-menu @click="handleActionClick">
								<a-menu-item key="all">全选</a-menu-item>
								<a-menu-item key="none">全不选</a-menu-item>
								<a-menu-item key="invert">反选</a-menu-item>
							</a-menu>
						</template>
					</a-dropdown>
					<a-input-search v-model:value="searchText" placeholder="搜索部门" allowClear />
				</div>
				<div class="tree-scroll">
					<BasicTree
						:key="searchKeyword || 'all'"
						ref="treeRef"
						v-model:expandedKeys="expandedKeys"
						:treeData="displayTree"
						:checkable="multiple"
						:checkStrictly="checkStrictly"
						@check="handleTreeCheck"
						@select="handleTreeSelect"
					>
						<template #title="{ title, key }">
							<span class="dept-tree-title-cell">
								<span v-if="!multiple" class="dept-radio" :class="{ 'dept-radio-checked': isChecked(key) }"></span>
								<span v-if="getMatchIndex(title) >= 0">
									<span>{{ String(title).slice(0, getMatchIndex(title)) }}</span>
									<span class="dept-tree-highlight">{{ searchKeyword }}</span>
									<span>{{ String(title).slice(getMatchIndex(title) + searchKeyword.length) }}</span>
								</span>
								<span v-else>{{ title }}</span>
							</span>
						</template>
					</BasicTree>
				</div>
			</div>
			<!--右侧已选部门列表-->
			<div class="dept-selected-panel">
				<div class="selected-header">
					<a-input-search v-model:value="selectedSearchText" placeholder="搜索已选部门" allowClear />
					<span class="selected-title">已选部门：{{ selectedDepts.length }} 个</span>
				</div>
				<div class="selected-list">
					<div v-for="dept in filteredSelectedDepts" :key="dept.id" class="selected-item">
						<span class="selected-item-name" :title="dept.name">{{ dept.name }}</span>
						<CloseOutlined class="selected-item-close" @click="handleRemove(dept.id)" />
					</div>
					<div v-if="!filteredSelectedDepts.length" class="no-data">
						<a-empty description="暂无选择" />
					</div>
				</div>
			</div>
		</div>
	</BasicModal>
</template>

<script lang="ts" setup>
	import { ref, computed, nextTick, watch } from 'vue';
	import { BasicModal, useModalInner } from '/@/components/Modal';
	import { BasicTree } from '/@/components/Tree';
	import { queryTreeList } from '/@/api/common/api';
	import { CloseOutlined, DownOutlined } from '@ant-design/icons-vue';
	import { filter } from '/@/utils/helper/treeHelper';

	defineOptions({ inheritAttrs: false });

	const props = withDefaults(
		defineProps<{
			title?: string;
			//是否层级独立（勾选父节点不联动子节点），默认独立
			checkStrictly?: boolean;
			//是否多选，单选时屏蔽全选/全不选/反选
			multiple?: boolean;
		}>(),
		{
			title: '选择部门',
			checkStrictly: true,
			multiple: true,
		}
	);

	const emit = defineEmits<{
		(e: 'select', data: { ids: string[]; rows: Array<{ id: string; name: string }> }): void;
		(e: 'close'): void;
		(e: 'register', instance: unknown): void;
	}>();

	const treeRef = ref<any>(null);
	//部门树数据
	const treeData = ref<any[]>([]);
	const expandedKeys = ref<string[]>([]);
	//搜索关键字
	const searchText = ref('');
	//过滤/高亮使用的关键字
	const searchKeyword = computed(() => searchText.value.trim());
	//左侧树展示数据（搜索时过滤）
	const displayTree = computed(() => {
		const keyword = searchKeyword.value;
		if (!keyword) {
			return treeData.value;
		}
		return filter(treeData.value, (node: any) => String(node.title ?? '').includes(keyword));
	});

	/** 搜索关键字在标题中的位置，-1 表示不匹配 */
	function getMatchIndex(title: any): number {
		const keyword = searchKeyword.value;
		if (!keyword || title == null) {
			return -1;
		}
		return String(title).indexOf(keyword);
	}
	//已勾选部门id
	const checkedIds = ref<string[]>([]);

	/** 单选模式下节点是否已选中 */
	function isChecked(key: any): boolean {
		return checkedIds.value.includes(String(key ?? ''));
	}
	//右侧已选部门
	const selectedDepts = ref<Array<{ id: string; name: string }>>([]);
	//已选部门搜索
	const selectedSearchText = ref('');
	const selectedSearchKeyword = computed(() => selectedSearchText.value.trim());
	const filteredSelectedDepts = computed(() => {
		const keyword = selectedSearchKeyword.value;
		const list = selectedDepts.value;
		if (!keyword) {
			return list;
		}
		return list.filter((dept) => String(dept.name ?? '').includes(keyword));
	});
	//部门id -> 部门名称
	const nameMap = new Map<string, string>();

	//注册弹框
	const [registerModal, { closeModal }] = useModalInner(async (data) => {
		checkedIds.value = (data?.ids || []).map((id) => String(id));
		selectedSearchText.value = '';
		await loadTreeData();
		syncSelected();
		//回显已选部门
		nextTick(() => {
			treeRef.value?.setCheckedKeys({ checked: [...checkedIds.value], halfChecked: [] });
		});
	});

	async function loadTreeData() {
		const res = await queryTreeList();
		nameMap.clear();
		treeData.value = toTreeNodes(res || []);
		searchText.value = '';
		//默认展开第一级
		expandedKeys.value = treeData.value.map((node) => node.key);
	}

	function toTreeNodes(list: any[]): any[] {
		return (list || []).map((item) => {
			const id = String(item.id);
			const name = item.departCode || item.departName || item.title || id;
			nameMap.set(id, name);
			const children = item.children?.length ? toTreeNodes(item.children) : undefined;
			return { key: id, title: name, children };
		});
	}

	/** 收集树中全部节点key */
	function collectKeys(list: any[]): string[] {
		const keys: string[] = [];
		(list || []).forEach((node) => {
			keys.push(node.key);
			if (node.children?.length) {
				keys.push(...collectKeys(node.children));
			}
		});
		return keys;
	}

	/** 操作菜单：全选/全不选/反选，均只作用于当前过滤结果 */
	function handleActionClick({ key }: { key: string }) {
		const visibleKeys = collectKeys(displayTree.value);
		const visibleSet = new Set(visibleKeys);
		const currentSet = new Set(checkedIds.value);
		if (key === 'all') {
			//未选中的按过滤树顺序追加到末尾
			checkedIds.value = [...checkedIds.value, ...visibleKeys.filter((item) => !currentSet.has(item))];
		} else if (key === 'none') {
			checkedIds.value = checkedIds.value.filter((item) => !visibleSet.has(item));
		} else if (key === 'invert') {
			//已选中的移除，新选中的追加到末尾
			const remain = checkedIds.value.filter((item) => !visibleSet.has(item));
			const added = visibleKeys.filter((item) => !currentSet.has(item));
			checkedIds.value = [...remain, ...added];
		}
		syncSelected();
		treeRef.value?.setCheckedKeys({ checked: [...checkedIds.value], halfChecked: [] });
	}

	//搜索后展开过滤树，清空搜索恢复第一级展开
	watch(searchText, async (val) => {
		if (!val.trim()) {
			expandedKeys.value = treeData.value.map((node) => node.key);
		} else {
			expandedKeys.value = collectKeys(displayTree.value);
		}
		//树按关键字重建后恢复勾选
		await nextTick();
		treeRef.value?.setCheckedKeys({ checked: [...checkedIds.value], halfChecked: [] });
	});

	/** 勾选值兼容层级独立（{checked,halfChecked}）与层级关联（数组）两种形态 */
	function normalizeCheckedKeys(keys: any): string[] {
		if (Array.isArray(keys)) {
			return keys.map((item) => String(item));
		}
		if (keys && Array.isArray(keys.checked)) {
			return keys.checked.map((item) => String(item));
		}
		return [];
	}

	function handleTreeCheck(keys: any) {
		const next = normalizeCheckedKeys(keys);
		//单选：只保留最后勾选的节点
		if (!props.multiple) {
			const added = next.filter((item) => !checkedIds.value.includes(item));
			if (added.length) {
				handleSingleToggle(added[added.length - 1]);
			} else if (!next.length) {
				checkedIds.value = [];
				syncSelected();
			}
			return;
		}
		//树勾选事件返回的 key 按树中顺序，这里保留已选顺序、新增项追加到末尾
		const nextSet = new Set(next);
		const prevSet = new Set(checkedIds.value);
		checkedIds.value = [...checkedIds.value.filter((item) => nextSet.has(item)), ...next.filter((item) => !prevSet.has(item))];
		syncSelected();
	}

	/** 点击树节点标题：自动勾选/取消勾选 */
	function handleTreeSelect(_selectedKeys: any[], e: any) {
		const key = String(e?.node?.key ?? '');
		if (!key) return;
		//单选：点击即选中该节点并替换原有选择，再次点击取消
		if (!props.multiple) {
			handleSingleToggle(key);
			return;
		}
		if (checkedIds.value.includes(key)) {
			checkedIds.value = checkedIds.value.filter((item) => item !== key);
		} else {
			checkedIds.value = [...checkedIds.value, key];
		}
		syncSelected();
		treeRef.value?.setCheckedKeys({ checked: [...checkedIds.value], halfChecked: [] });
	}

	/** 单选模式：选中该节点并清空其它，再次点击取消 */
	function handleSingleToggle(key: string) {
		checkedIds.value = checkedIds.value.includes(key) ? [] : [key];
		syncSelected();
		treeRef.value?.setCheckedKeys({ checked: [...checkedIds.value], halfChecked: [] });
	}

	function syncSelected() {
		selectedDepts.value = checkedIds.value.map((id) => ({ id, name: nameMap.get(id) || id }));
	}

	/** 右侧移除部门：同步取消树节点勾选 */
	function handleRemove(id: string) {
		checkedIds.value = checkedIds.value.filter((item) => item !== id);
		syncSelected();
		treeRef.value?.setCheckedKeys({ checked: [...checkedIds.value], halfChecked: [] });
	}

	function handleOk() {
		emit('select', { ids: [...checkedIds.value], rows: [...selectedDepts.value] });
		closeModal();
	}

	function handleVisibleChange(visible: boolean) {
		if (visible === false) {
			setTimeout(() => {
				emit('close');
			}, 300);
		}
	}
</script>

<style lang="less" scoped>
	.dept-select-body {
		display: flex;
		justify-content: space-between;
		padding: 8px;
	}

	.dept-tree-panel,.dept-selected-panel {
		width: calc(50% - 4px);
	}

	.dept-tree-panel {
		display: flex;
		flex-direction: column;
		padding: 8px;
		overflow: hidden;
		border: 1px solid #e8e8e8;
		border-radius: 2px;

		.tree-header {
			display: flex;
			align-items: center;
			gap: 8px;
			margin-bottom: 8px;

			.ant-input-search {
				flex: 1;
				min-width: 0;
			}
		}

		.tree-scroll {
			flex: 1;
			min-height: 0;
			overflow: hidden;

			//BasicTree 内部 Spin 包装默认随内容撑高，需撑满容器才能让树自身滚动
			:deep(.ant-spin-nested-loading),
			:deep(.ant-spin-container),
			:deep(.scroll-container) {
				height: 100% !important;
			}
		}
	}

	//搜索关键字高亮
	.dept-tree-highlight {
		color: #f50;
	}

	//单选模式：节点标题前的单选框
	.dept-tree-title-cell {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.dept-radio {
		display: inline-block;
		flex: none;
		position: relative;
		width: 14px;
		height: 14px;
		border: 1px solid #d9d9d9;
		border-radius: 50%;
		transition: all 0.2s;

		&-checked {
			border-color: #1677ff;

			&::after {
				content: '';
				position: absolute;
				top: 50%;
				left: 50%;
				width: 6px;
				height: 6px;
				border-radius: 50%;
				background: #1677ff;
				transform: translate(-50%, -50%);
			}
		}
	}

	.dept-selected-panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		padding: 8px;
		border: 1px solid #e8e8e8;
		border-radius: 2px;

		.selected-header {
			flex: none;
			display: flex;
			justify-content: space-between;
			align-items: center;
			gap: 8px;
			margin-bottom: 8px;

			.selected-title {
				flex: none;
				color: rgba(0, 0, 0, 0.85);
				font-weight: 500;
			}

			.ant-input-search {
				width: 200px;
			}
		}

		.selected-list {
			flex: 1;
			min-height: 0;
			overflow: auto;
		}

		.selected-item {
			display: flex;
			align-items: center;
			gap: 8px;
			margin-bottom: 4px;
			padding: 4px 8px;
			border-radius: 2px;
			background: #f5f5f5;
			user-select: none;

			.selected-item-name {
				flex: 1;
				min-width: 0;
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
			}

			.selected-item-close {
				flex: none;
				color: rgba(0, 0, 0, 0.45);
				cursor: pointer;

				&:hover {
					color: #ff4d4f;
				}
			}
		}

		.no-data {
			padding: 24px 0;
		}
	}
</style>
