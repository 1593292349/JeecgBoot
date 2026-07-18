<template>
	<BasicModal
		v-slot="{ containerSize: { height } }"
		v-bind="$attrs"
		:title="title"
		:width="860"
		:height="680"
		@register="registerModal"
		@ok="handleOk"
		@visible-change="handleVisibleChange"
		okText="确定"
		cancelText="取消"
		destroyOnClose
	>
		<div :style="{ height: `${height}px` }" class="user-select-body">
			<!--左侧部门树（点击节点筛选人员）-->
			<div class="dept-tree-panel">
				<div class="tree-header">
					<a-input-search v-model:value="deptSearchText" placeholder="搜索部门" allowClear />
				</div>
				<div class="tree-scroll">
					<BasicTree
						:key="deptSearchKeyword || 'all'"
						ref="treeRef"
						v-model:expandedKeys="expandedKeys"
						v-model:selectedKeys="selectedDeptKeys"
						:treeData="displayDeptTree"
						:checkable="false"
						@select="handleDeptSelect"
					>
						<template #title="{ title }">
							<span v-if="getMatchIndex(title) >= 0">
								<span>{{ String(title).slice(0, getMatchIndex(title)) }}</span>
								<span class="dept-tree-highlight">{{ deptSearchKeyword }}</span>
								<span>{{ String(title).slice(getMatchIndex(title) + deptSearchKeyword.length) }}</span>
							</span>
							<span v-else>{{ title }}</span>
						</template>
					</BasicTree>
				</div>
			</div>
			<!--右侧：上人员数据、下已选人员-->
			<div class="user-panels">
				<div class="user-list-panel">
					<div class="list-header">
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
						<a-input-search v-model:value="userSearchText" placeholder="搜索人员" allowClear />
					</div>
					<div class="user-list-scroll">
						<div
							v-for="user in filteredUsers"
							:key="user.id"
							class="user-item"
							:class="{ 'user-item-checked': isUserChecked(user.id) }"
							@click="toggleUser(user)"
						>
							<span v-if="multiple" class="user-checkbox" :class="{ 'user-checkbox-checked': isUserChecked(user.id) }"></span>
							<span v-else class="user-radio" :class="{ 'user-radio-checked': isUserChecked(user.id) }"></span>
							<span class="user-item-name">{{ user.realname }}</span>
							<span class="user-item-org">{{ user.orgCodeTxt }}</span>
						</div>
						<div v-if="!filteredUsers.length" class="no-data">
							<a-empty description="暂无数据" />
						</div>
					</div>
				</div>
				<div class="user-selected-panel">
					<div class="selected-header">
						<a-input-search v-model:value="selectedSearchText" placeholder="搜索已选人员" allowClear />
						<span class="selected-title">已选人员：{{ selectedUsers.length }} 个</span>
					</div>
					<div class="selected-list">
						<div v-for="user in filteredSelectedUsers" :key="user.id" class="selected-item">
							<span class="selected-item-name" :title="user.realname">{{ user.realname }}</span>
							<span class="selected-item-org">{{ user.orgCodeTxt }}</span>
							<CloseOutlined class="selected-item-close" @click="handleRemove(user.id)" />
						</div>
						<div v-if="!filteredSelectedUsers.length" class="no-data">
							<a-empty description="暂无选择" />
						</div>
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
	import { defHttp } from '/@/utils/http/axios';
	import { CloseOutlined, DownOutlined } from '@ant-design/icons-vue';
	import { filter } from '/@/utils/helper/treeHelper';
	import { initDictOptions } from '/@/utils/dict';

	defineOptions({ inheritAttrs: false });

	const props = withDefaults(
		defineProps<{
			title?: string;
			//是否多选，单选时选择一个人员即替换
			multiple?: boolean;
		}>(),
		{
			title: '选择人员',
			multiple: true,
		}
	);

	const emit = defineEmits<{
		(e: 'select', data: { ids: string[]; rows: Array<{ id: string; realname: string }> }): void;
		(e: 'close'): void;
		(e: 'register', instance: unknown): void;
	}>();

	const treeRef = ref<any>(null);
	//部门树数据
	const treeData = ref<any[]>([]);
	const expandedKeys = ref<string[]>([]);
	//选中的部门（用于筛选人员）
	const selectedDeptKeys = ref<string[]>([]);
	const selectedDeptId = ref('');
	//部门搜索
	const deptSearchText = ref('');
	const deptSearchKeyword = computed(() => deptSearchText.value.trim());
	const displayDeptTree = computed(() => {
		const keyword = deptSearchKeyword.value;
		if (!keyword) {
			return treeData.value;
		}
		return filter(treeData.value, (node: any) => String(node.title ?? '').includes(keyword));
	});

	/** 搜索关键字在部门标题中的位置，-1 表示不匹配 */
	function getMatchIndex(title: any): number {
		const keyword = deptSearchKeyword.value;
		if (!keyword || title == null) {
			return -1;
		}
		return String(title).indexOf(keyword);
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

	//人员数据
	const allUsers = ref<any[]>([]);
	//部门人员缓存 departId -> 人员列表
	const deptUsersMap = ref<Record<string, any[]>>({});
	//人员搜索
	const userSearchText = ref('');
	const userSearchKeyword = computed(() => userSearchText.value.trim());
	//已选人员id与姓名映射
	const selectedIds = ref<string[]>([]);
	const nameMap = ref<Record<string, string>>({});
	//用户id与完整用户对象映射（供确定时回传部门等信息）
	const userMap = ref<Record<string, any>>({});

	//当前部门下人员，未过滤部门时为全量
	const currentUsers = computed(() => {
		const list = selectedDeptId.value ? deptUsersMap.value[selectedDeptId.value] ?? [] : allUsers.value;
		return list;
	});

	//人员列表（按搜索关键字过滤）
	const filteredUsers = computed(() => {
		const keyword = userSearchKeyword.value;
		const list = currentUsers.value;
		if (!keyword) {
			return list;
		}
		return list.filter((user) => String(user.realname ?? '').includes(keyword));
	});

	//已选人员（按选择顺序），优先取完整用户对象
	const selectedUsers = computed(() =>
		selectedIds.value.map((id) => userMap.value[id] ?? { id, realname: nameMap.value[id] ?? id })
	);
	//已选人员搜索
	const selectedSearchText = ref('');
	const selectedSearchKeyword = computed(() => selectedSearchText.value.trim());
	const filteredSelectedUsers = computed(() => {
		const keyword = selectedSearchKeyword.value;
		const list = selectedUsers.value;
		if (!keyword) {
			return list;
		}
		return list.filter((user) => String(user.realname ?? '').includes(keyword));
	});

	function isUserChecked(id: any): boolean {
		return selectedIds.value.includes(String(id ?? ''));
	}

	/** 点击人员：多选追加/移除，单选替换 */
	function toggleUser(user: any) {
		const id = String(user.id);
		if (!props.multiple) {
			selectedIds.value = selectedIds.value.includes(id) ? [] : [id];
			return;
		}
		if (selectedIds.value.includes(id)) {
			selectedIds.value = selectedIds.value.filter((item) => item !== id);
		} else {
			selectedIds.value = [...selectedIds.value, id];
		}
	}

	/** 操作菜单：全选/全不选/反选，均只作用于当前过滤后的人员数据 */
	function handleActionClick({ key }: { key: string }) {
		const visibleIds = filteredUsers.value.map((user) => String(user.id));
		const visibleSet = new Set(visibleIds);
		const currentSet = new Set(selectedIds.value);
		if (key === 'all') {
			//未选中的追加到末尾
			selectedIds.value = [...selectedIds.value, ...visibleIds.filter((id) => !currentSet.has(id))];
		} else if (key === 'none') {
			selectedIds.value = selectedIds.value.filter((id) => !visibleSet.has(id));
		} else if (key === 'invert') {
			//已选中的移除，新选中的追加到末尾
			const remain = selectedIds.value.filter((id) => !visibleSet.has(id));
			const added = visibleIds.filter((id) => !currentSet.has(id));
			selectedIds.value = [...remain, ...added];
		}
	}

	function handleRemove(id: string) {
		selectedIds.value = selectedIds.value.filter((item) => item !== id);
	}

	//region 部门树
	async function loadTreeData() {
		const res = await queryTreeList();
		treeData.value = toTreeNodes(res || []);
		//默认展开第一级
		expandedKeys.value = treeData.value.map((node) => node.key);
	}

	function toTreeNodes(list: any[]): any[] {
		return (list || []).map((item) => {
			const id = String(item.id);
			const name = item.departCode || item.departName || item.title || id;
			const children = item.children?.length ? toTreeNodes(item.children) : undefined;
			return { key: id, title: name, children };
		});
	}

	/** 点击部门节点：筛选该部门人员，再次点击同一节点取消筛选 */
	async function handleDeptSelect(_selectedKeys: any[], e: any) {
		const key = String(e?.node?.key ?? '');
		if (!key) return;
		if (selectedDeptId.value === key) {
			clearDeptFilter();
			return;
		}
		selectedDeptId.value = key;
		selectedDeptKeys.value = [key];
		await loadDeptUsers(key);
	}

	/** 取消部门筛选，回到全量人员 */
	function clearDeptFilter() {
		selectedDeptId.value = '';
		selectedDeptKeys.value = [];
		treeRef.value?.setSelectedKeys?.([]);
	}

	async function loadDeptUsers(deptId: string) {
		if (deptUsersMap.value[deptId]) {
			return;
		}
		const records = await fetchUsers(deptId);
		deptUsersMap.value[deptId] = records;
		records.forEach((user: any) => {
			const id = String(user.id);
			userMap.value[id] = user;
			nameMap.value[id] = user.realname;
		});
	}
	//endregion

	//region 人员数据
	/** 查询全量用户（不分页），可按部门（含子部门）过滤 */
	async function fetchUsers(departId?: string): Promise<any[]> {
		const res: any = await defHttp.get({
			url: '/sys/user/queryAllUsers',
			params: departId ? { departId } : {},
		});
		return Array.isArray(res) ? res : [];
	}

	async function loadAllUsers() {
		const records = await fetchUsers();
		allUsers.value = records;
		records.forEach((user: any) => {
			const id = String(user.id);
			userMap.value[id] = user;
			nameMap.value[id] = user.realname;
		});
	}

	/** 已选人员姓名缺失时用字典补齐 */
	async function fillNamesFromDict() {
		if (!selectedIds.value.length) return;
		const options: any[] = await initDictOptions('sys_user,realname,id');
		options.forEach((item) => {
			const id = String(item.value);
			if (!nameMap.value[id]) {
				nameMap.value[id] = item.text ?? item.label ?? id;
			}
		});
	}
	//endregion

	//region 弹窗
	const [registerModal, { closeModal }] = useModalInner(async (data) => {
		selectedIds.value = (data?.ids || []).map((item: any) => String(item));
		deptSearchText.value = '';
		userSearchText.value = '';
		selectedSearchText.value = '';
		clearDeptFilter();
		await loadTreeData();
		await loadAllUsers();
		await fillNamesFromDict();
	});

	function handleOk() {
		emit('select', { ids: [...selectedIds.value], rows: selectedUsers.value.map((user) => ({ ...user })) });
		closeModal();
	}

	function handleVisibleChange(visible: boolean) {
		if (!visible) {
			setTimeout(() => emit('close'), 300);
		}
	}
	//endregion

	//搜索后展开过滤树，清空搜索恢复第一级展开；重建树后恢复选中部门高亮
	watch(deptSearchText, (val) => {
		if (!val.trim()) {
			expandedKeys.value = treeData.value.map((node) => node.key);
		} else {
			expandedKeys.value = collectKeys(displayDeptTree.value);
		}
		nextTick(() => {
			treeRef.value?.setSelectedKeys?.([...selectedDeptKeys.value]);
		});
	});
</script>

<style lang="less" scoped>
	.user-select-body {
		display: flex;
		justify-content: space-between;
		padding: 8px;
		box-sizing: border-box;

		.dept-tree-panel,.user-panels {
			width: calc(50% - 4px);

		}

		.dept-tree-panel {
			display: flex;
			flex-direction: column;
			flex: none;
			overflow: hidden;
			border: 1px solid #e8e8e8;
			border-radius: 2px;

			.tree-header {
				display: flex;
				align-items: center;
				gap: 8px;
				padding: 8px;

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

		.user-panels {
			display: flex;
			flex-direction: column;
			gap: 8px;

			.user-list-panel,
			.user-selected-panel {
				display: flex;
				flex-direction: column;
				min-height: 0;
				border: 1px solid #e8e8e8;
				border-radius: 2px;
			}

			.user-list-panel {
				flex: 1;
			}

			.user-selected-panel {
				flex: 1;
				padding: 8px;
			}
		}
	}

	//搜索关键字高亮
	.dept-tree-highlight {
		color: #f50;
	}

	//人员列表中的人员行
	.list-header {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px;
		border-bottom: 1px solid #f0f0f0;

		.ant-input-search {
			flex: 1;
			min-width: 0;
		}
	}

	.user-list-scroll {
		flex: 1;
		min-height: 0;
		padding: 4px 8px;
		overflow: auto;
	}

	.user-item {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
		cursor: pointer;
		border-radius: 2px;
		user-select: none;

		&:hover {
			background: #f5f5f5;
		}

		&-checked {
			background: #e6f4ff;
		}

		&-name {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		&-org {
			margin-left: auto;
			color: rgba(0, 0, 0, 0.45);
			font-size: 12px;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
	}

	//多选复选框
	.user-checkbox {
		flex: none;
		position: relative;
		width: 16px;
		height: 16px;
		border: 1px solid #d9d9d9;
		border-radius: 2px;
		background: #fff;
		transition: all 0.2s;

		&-checked {
			border-color: #1677ff;
			background: #1677ff;

			&::after {
				content: '';
				position: absolute;
				top: 1px;
				left: 5px;
				width: 4px;
				height: 9px;
				border: 2px solid #fff;
				border-top: 0;
				border-left: 0;
				transform: rotate(45deg);
			}
		}
	}

	//单选单选框
	.user-radio {
		flex: none;
		position: relative;
		width: 16px;
		height: 16px;
		border: 1px solid #d9d9d9;
		border-radius: 50%;
		background: #fff;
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

	//已选人员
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
		padding: 4px 8px;
		border-radius: 2px;
		background: #f5f5f5;
		margin-bottom: 4px;
		user-select: none;

		&-name {
			flex: 1;
			min-width: 0;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		&-org {
			flex: none;
			color: rgba(0, 0, 0, 0.45);
			font-size: 12px;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		&-close {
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
</style>
