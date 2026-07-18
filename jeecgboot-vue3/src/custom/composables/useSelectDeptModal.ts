import { defineComponent, getCurrentInstance, h, ref, unref } from 'vue';
import { ConfigProvider } from 'ant-design-vue';
import { createVueInstance } from '/@/custom/function';
import { useAppProviderContext } from '/@/components/Application';
import { createAppProviderContext } from '/@/components/Application/src/useAppContext';
import { prefixCls as defaultPrefixCls } from '/@/settings/designSetting';
import { useLocale } from '/@/locales/useLocale';
import SelectModal from '/@/custom/components/CustomDeptSelect/SelectModal.vue';
import { useModal } from '/@/components/Modal';

interface ShowSelectDeptModalOptions {
	title?: string;
	selectedIds?: string[];
	//是否多选，默认多选
	multiple?: boolean;
}

//独立实例挂载时不会继承 AppProvider 的 provide，
//这里补一份应用上下文，避免 BasicTable、BasicForm 等组件取不到 prefixCls，样式类名变成 undefined-xxx
const AppProviderContext = defineComponent({
	name: 'CustomDeptSelectAppProvider',
	props: {
		prefixCls: {
			type: String,
			default: '',
		},
		isMobile: {
			type: Boolean,
			default: false,
		},
	},
	setup(props, { slots }) {
		createAppProviderContext({
			prefixCls: ref(props.prefixCls || defaultPrefixCls),
			isMobile: ref(props.isMobile),
		});
		//独立实例同样取不到 App.vue 中 ConfigProvider 的 locale，这里补上，避免分页等组件显示英文
		const { getAntdLocale } = useLocale();
		return () =>
			h(
				ConfigProvider,
				{ locale: unref(getAntdLocale) },
				{
					default: () => slots.default?.(),
				}
			);
	},
});

export default function () {
	const parent = getCurrentInstance();
	const appContext = useAppProviderContext();

	function showSelectDeptModal(
		options: ShowSelectDeptModalOptions = {},
	): Promise<{ ids: string[]; rows: any[] } | false> {
		const [register, { openModal }] = useModal();
		return createVueInstance<{ ids: string[]; rows: any[] } | false>(
			({ destroy, resolve }) => {
				setTimeout(() => openModal(true, { ids: options.selectedIds || [] }), 100);
				return h(
					AppProviderContext,
					{
						prefixCls: appContext.prefixCls,
						isMobile: appContext.isMobile,
					},
					{
						default: () =>
							h(SelectModal, {
								title: options.title || '选择部门',
								multiple: options.multiple,
								onRegister: register,
								onSelect(data: { ids: string[]; rows: any[] }) {
									resolve(data);
								},
								onClose() {
									resolve(false);
									destroy();
								},
							}),
					}
				);
			},
			{ parent: parent || undefined }
		);
	}

	return { showSelectDeptModal };
}
