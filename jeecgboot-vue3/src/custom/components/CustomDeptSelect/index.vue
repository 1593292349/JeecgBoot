<template>
	<div class="dept-select">
		<div class="select-main">
			<JDictSelectTag
				v-bind="$attrs"
				:value="selectValue"
				:dictCode="dictCode"
				:mode="multiple ? 'multiple' : undefined"
				:placeholder="placeholder"
				:maxTagCount="multiple ? maxTagCount : undefined"
				:disabled="disabled"
				:showChooseOption="false"
				@change="handleSelectChange"
			/>
		</div>
		<a-button v-if="!disabled && showButton" type="primary" :disabled="disabled" @click="openModalHandler">选择</a-button>
		<FormItemRest>
			<SelectModal :title="title" :multiple="multiple" @register="registerModal" @select="handleSelect" />
		</FormItemRest>
	</div>
</template>

<script lang="ts" setup>
	import { computed, ref, watch } from 'vue';
	import { FormItemRest } from 'ant-design-vue';
	import { useModal } from '/@/components/Modal';
	import JDictSelectTag from '/@/components/Form/src/jeecg/components/JDictSelectTag.vue';
	import { queryTreeList } from '/@/api/common/api';
	import SelectModal from './SelectModal.vue';

	defineOptions({ inheritAttrs: false });

	const props = withDefaults(
		defineProps<{
			value?: string | string[];
			disabled?: boolean;
			placeholder?: string;
			maxTagCount?: number;
			//是否多选
			multiple?: boolean;
			//弹窗标题
			title?: string;
			//是否显示"选择"按钮
			showButton?: boolean;
			//字典code，默认部门表
			dictCode?: string;
		}>(),
		{
			value: '',
			disabled: false,
			placeholder: '请选择部门',
			multiple: true,
			title: '选择部门',
			showButton: true,
			dictCode: 'sys_depart,depart_name,id',
		}
	);

	const emit = defineEmits<{
		(e: 'change', value: string): void;
		(e: 'update:value', value: string): void;
		(e: 'select', rows: any[]): void;
	}>();

	//已选部门id（内部统一数组，单选取第一个）
	const selectedIds = ref<string[]>([]);

	//传给字典组件的值：多选数组，单选单值
	const selectValue = computed(() => (props.multiple ? selectedIds.value : selectedIds.value[0] ?? undefined));

	function normalizeIds(values: any): string[] {
		if (values == null || values === '') return [];
		const list = Array.isArray(values) ? values : String(values).split(',');
		return list.map((item) => String(item)).filter(Boolean);
	}

	watch(
		() => props.value,
		(val) => {
			selectedIds.value = normalizeIds(val);
		},
		{ immediate: true }
	);

	//region 弹窗选择
	const [registerModal, { openModal }] = useModal();

	function openModalHandler() {
		if (props.disabled) return;
		openModal(true, { ids: selectedIds.value });
	}

	function handleSelect({ ids, rows }: { ids: string[]; rows: any[] }) {
		selectedIds.value = (ids || []).map((item) => String(item));
		//回传选中部门记录，供表单联动其它字段
		emit('select', rows || []);
		emitValue(selectedIds.value);
	}
	//endregion

	function handleSelectChange(values: any) {
		selectedIds.value = normalizeIds(values);
		emitValue(selectedIds.value);
		//下拉框直接选择也要回传选中部门记录，供表单联动其它字段
		emitSelectedRows([...selectedIds.value]);
	}

	//region 部门数据缓存（下拉框选择时无弹窗回传的 rows，按 id 补齐完整记录）
	let deptListCache: any[] | null = null;
	let loadingPromise: Promise<any[]> | null = null;

	function flattenDepts(list: any[], out: any[] = []): any[] {
		(list || []).forEach((item) => {
			const id = String(item.id);
			out.push({ id, name: item.departCode || item.departName || item.title || id });
			if (item.children?.length) flattenDepts(item.children, out);
		});
		return out;
	}

	async function fetchAllDepts(): Promise<any[]> {
		if (deptListCache) return deptListCache;
		if (!loadingPromise) {
			loadingPromise = queryTreeList()
				.then((res: any) => {
					deptListCache = flattenDepts(Array.isArray(res) ? res : []);
					return deptListCache as any[];
				})
				.finally(() => {
					loadingPromise = null;
				});
		}
		return loadingPromise;
	}

	async function emitSelectedRows(ids: string[]) {
		if (!ids.length) {
			emit('select', []);
			return;
		}
		const depts = await fetchAllDepts();
		//请求期间选择已变化，丢弃过期结果
		if (ids.join(',') !== selectedIds.value.join(',')) return;
		const idSet = new Set(ids.map((id) => String(id)));
		const rows = depts.filter((dept) => idSet.has(String(dept.id)));
		emit('select', rows);
	}
	//endregion

	function emitValue(ids: string[]) {
		//单选回传单值，多选回传逗号分隔
		const val = props.multiple ? ids.join(',') : ids[0] ?? '';
		emit('change', val);
		emit('update:value', val);
	}
</script>

<style lang="less" scoped>
	.dept-select {
		display: flex;
		gap: 8px;
		width: 100%;

		.select-main {
			flex: 1;
			min-width: 0;
		}
	}
</style>