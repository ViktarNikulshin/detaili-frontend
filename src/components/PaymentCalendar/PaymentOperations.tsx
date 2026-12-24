/**
 * Журнал операций периода: фильтры, таблица и строка добавления/правки.
 *
 * Форма вынесена в один компонент `OperationFormRow`, чтобы новая и
 * редактируемая строки не расходились по разметке и поведению.
 */
import React, { memo, useMemo, useState } from 'react';
import DatePicker from 'react-datepicker';
import { ru } from 'date-fns/locale';
import moment from 'moment';
import { FaEdit, FaPlus, FaSave, FaTimes, FaTrashAlt } from 'react-icons/fa';
import {
    PcAccount,
    PcDirection,
    PcOperation,
    PC_ACCOUNTS,
} from '../../types/paymentCalendar';
import { getCategoryLabel, getCategoryOptions } from './pcMatrix';
import {
    formatIsoDate,
    formatMoney,
    getAccountLabel,
    OperationDraft,
} from './pcUtils';

export type DirectionFilter = 'ALL' | PcDirection;
export type AccountFilter = 'ALL' | PcAccount;

interface FormRowProps {
    draft: OperationDraft;
    saving: boolean;
    minDate?: Date;
    maxDate?: Date;
    onDraftChange: (patch: Partial<OperationDraft>) => void;
    onSave: () => void;
    onCancel: () => void;
}

const OperationFormRow: React.FC<FormRowProps> = ({
    draft,
    saving,
    minDate,
    maxDate,
    onDraftChange,
    onSave,
    onCancel,
}) => {
    const selectedDate = useMemo(() => {
        const parsed = moment(draft.date, 'YYYY-MM-DD', true);
        return parsed.isValid() ? parsed.toDate() : null;
    }, [draft.date]);
    const categoryOptions = getCategoryOptions(draft.direction);

    return (
        <tr className="editable-row">
            <td>
                <DatePicker
                    selected={selectedDate}
                    locale={ru}
                    onChange={(date: Date | null) =>
                        date && onDraftChange({ date: moment(date).format('YYYY-MM-DD') })
                    }
                    dateFormat="dd.MM.yyyy"
                    minDate={minDate}
                    maxDate={maxDate}
                    className="inline-input"
                    aria-label="Дата операции"
                />
            </td>
            <td>
                <select
                    value={draft.direction}
                    onChange={e => onDraftChange({ direction: e.target.value as PcDirection })}
                    className="inline-input"
                    aria-label="Направление операции"
                >
                    <option value="INCOME">Приход</option>
                    <option value="EXPENSE">Расход</option>
                </select>
            </td>
            <td>
                <select
                    value={draft.category}
                    onChange={e => onDraftChange({ category: e.target.value as OperationDraft['category'] })}
                    className="inline-input"
                    aria-label="Статья операции"
                >
                    {categoryOptions.map(category => (
                        <option key={category} value={category}>{getCategoryLabel(category)}</option>
                    ))}
                </select>
            </td>
            <td>
                <select
                    value={draft.account}
                    onChange={e => onDraftChange({ account: e.target.value as PcAccount })}
                    className="inline-input"
                    aria-label="Счёт операции"
                >
                    {PC_ACCOUNTS.map(account => (
                        <option key={account} value={account}>{getAccountLabel(account)}</option>
                    ))}
                </select>
            </td>
            <td>
                <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    autoFocus
                    onFocus={e => e.currentTarget.select()}
                    value={draft.amount}
                    onChange={e => onDraftChange({ amount: e.target.value })}
                    className="inline-input"
                    placeholder="0.00"
                    aria-label="Сумма операции в BYN"
                />
            </td>
            <td>
                <input
                    type="text"
                    value={draft.description}
                    maxLength={500}
                    onChange={e => onDraftChange({ description: e.target.value })}
                    className="inline-input"
                    placeholder="Например: аренда / плёнка / коммуналка"
                    aria-label="Описание операции"
                />
            </td>
            <td className="action-icons-cell">
                <button
                    type="button"
                    disabled={saving}
                    onClick={onSave}
                    className="icon-btn save-icon"
                    aria-label="Сохранить операцию"
                    title="Сохранить"
                >
                    <FaSave aria-hidden="true" />
                </button>
                <button
                    type="button"
                    disabled={saving}
                    onClick={onCancel}
                    className="icon-btn cancel-icon"
                    aria-label="Отменить редактирование"
                    title="Отмена"
                >
                    <FaTimes aria-hidden="true" />
                </button>
            </td>
        </tr>
    );
};

interface Props {
    operations: PcOperation[];
    loading: boolean;
    loadError: boolean;
    saving: boolean;
    draft: OperationDraft | null;
    editingId: number | null;
    formError: string | null;
    periodStart?: string;
    periodEnd?: string;
    onDraftChange: (patch: Partial<OperationDraft>) => void;
    onStartAdd: () => void;
    onStartEdit: (operation: PcOperation) => void;
    onCancel: () => void;
    onSave: () => void;
    onDelete: (id: number) => void;
    onToggleExecuted: (operation: PcOperation, executed: boolean) => Promise<boolean>;
    onRetry: () => void;
}

const PaymentOperations = memo<Props>(({
    operations,
    loading,
    loadError,
    saving,
    draft,
    editingId,
    formError,
    periodStart,
    periodEnd,
    onDraftChange,
    onStartAdd,
    onStartEdit,
    onCancel,
    onSave,
    onDelete,
    onToggleExecuted,
    onRetry,
}) => {
    const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('ALL');
    const [accountFilter, setAccountFilter] = useState<AccountFilter>('ALL');
    const [togglingIds, setTogglingIds] = useState<number[]>([]);

    const filtered = useMemo(
        () => operations.filter(op => {
            if (directionFilter !== 'ALL' && op.direction !== directionFilter) return false;
            if (accountFilter !== 'ALL' && op.account !== accountFilter) return false;
            return true;
        }),
        [operations, directionFilter, accountFilter]
    );

    const hasActiveFilters = directionFilter !== 'ALL' || accountFilter !== 'ALL';
    const filtersLocked = draft !== null || saving;
    const minDate = periodStart ? moment(periodStart, 'YYYY-MM-DD', true).toDate() : undefined;
    const maxDate = periodEnd ? moment(periodEnd, 'YYYY-MM-DD', true).toDate() : undefined;

    const resetFilters = () => {
        setDirectionFilter('ALL');
        setAccountFilter('ALL');
    };

    const handleToggleExecuted = async (operation: PcOperation, executed: boolean) => {
        setTogglingIds(prev => [...prev, operation.id]);
        try {
            await onToggleExecuted(operation, executed);
        } catch {
            // Ошибку уже показывает родительский компонент в общем баннере.
        } finally {
            setTogglingIds(prev => prev.filter(id => id !== operation.id));
        }
    };

    const emptyMessage = hasActiveFilters
        ? 'Операций с выбранными фильтрами за период нет.'
        : 'За выбранный период операций нет.';

    return (
        <section id="pc-operations-anchor" className="pc-operations-section">
            <div className="pc-operations-header">
                <div className="pc-operations-title-group">
                    <h3 className="pc-operations-title">Операции за период</h3>
                    <div className="pc-filters" role="group" aria-label="Фильтры операций">
                        <label className="pc-filter-label">
                            <span>Тип</span>
                            <select
                                className="inline-input pc-filter-select"
                                value={directionFilter}
                                disabled={filtersLocked}
                                onChange={e => setDirectionFilter(e.target.value as DirectionFilter)}
                            >
                                <option value="ALL">Все</option>
                                <option value="INCOME">Приход</option>
                                <option value="EXPENSE">Расход</option>
                            </select>
                        </label>
                        <label className="pc-filter-label">
                            <span>Счёт</span>
                            <select
                                className="inline-input pc-filter-select"
                                value={accountFilter}
                                disabled={filtersLocked}
                                onChange={e => setAccountFilter(e.target.value as AccountFilter)}
                            >
                                <option value="ALL">Все</option>
                                {PC_ACCOUNTS.map(account => (
                                    <option key={account} value={account}>
                                        {getAccountLabel(account)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {hasActiveFilters && (
                            <button
                                type="button"
                                className="pc-link-btn"
                                disabled={filtersLocked}
                                onClick={resetFilters}
                            >
                                Сбросить фильтры
                            </button>
                        )}
                        {!loading && !loadError && (
                            <span className="pc-ops-count" aria-live="polite">
                                Показано {filtered.length} из {operations.length}
                            </span>
                        )}
                    </div>
                </div>

                {draft === null && editingId === null && !loading && !loadError && (
                    <button
                        type="button"
                        className="add-row-green-btn pc-add-operation-btn"
                        onClick={onStartAdd}
                    >
                        Добавить операцию
                        <FaPlus aria-hidden="true" />
                    </button>
                )}
            </div>

            {loading && (
                <div className="report-loading pc-ops-status" role="status">
                    Загрузка операций...
                </div>
            )}

            <div className="table-wrapper">
                <table
                    className="report-table pc-ops-table"
                    aria-label="Журнал операций платёжного календаря"
                >
                    <thead>
                        <tr>
                            <th scope="col" style={{ width: '10%' }}>Дата</th>
                            <th scope="col" style={{ width: '8%' }}>Тип</th>
                            <th scope="col" style={{ width: '16%' }}>Статья</th>
                            <th scope="col" style={{ width: '13%' }}>Счёт</th>
                            <th scope="col" style={{ width: '11%' }}>Сумма (BYN)</th>
                            <th scope="col" style={{ width: '22%' }}>Описание</th>
                            <th
                                scope="col"
                                style={{ width: '20%' }}
                                title="Чекбокс «проведено» отмечает факт проведения платежа или поступления"
                            >
                                Действия
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {loadError && !loading && (
                            <tr>
                                <td colSpan={7} className="pc-empty pc-empty-error">
                                    Не удалось загрузить операции.
                                    <button type="button" className="pc-link-btn" onClick={onRetry}>
                                        Повторить
                                    </button>
                                </td>
                            </tr>
                        )}

                        {!loadError && filtered.length === 0 && !loading && draft === null && (
                            <tr>
                                <td colSpan={7} className="pc-empty">
                                    {emptyMessage}
                                    {hasActiveFilters && (
                                        <button type="button" className="pc-link-btn" onClick={resetFilters}>
                                            Сбросить фильтры
                                        </button>
                                    )}
                                </td>
                            </tr>
                        )}

                        {!loadError && filtered.map(op => {
                            const isEditing = op.id === editingId && draft !== null;

                            if (isEditing && draft) {
                                return (
                                    <OperationFormRow
                                        key={op.id}
                                        draft={draft}
                                        saving={saving}
                                        minDate={minDate}
                                        maxDate={maxDate}
                                        onDraftChange={onDraftChange}
                                        onSave={onSave}
                                        onCancel={onCancel}
                                    />
                                );
                            }

                            const isAuto = op.sourceType === 'ORDER_AUTO';
                            return (
                                <tr key={op.id} className={isAuto ? 'pc-auto-row' : ''}>
                                    <td>{formatIsoDate(op.date)}</td>
                                    <td>
                                        <span className={`pc-direction-badge ${op.direction === 'INCOME' ? 'pc-in' : 'pc-out'}`}>
                                            {op.direction === 'INCOME' ? 'Приход' : 'Расход'}
                                        </span>
                                    </td>
                                    <td>{getCategoryLabel(op.category)}</td>
                                    <td>{getAccountLabel(op.account)}</td>
                                    <td className={op.direction === 'INCOME' ? 'pc-positive' : 'pc-negative'}>
                                        {op.direction === 'INCOME' ? '+' : '−'}{formatMoney(op.amount)}
                                    </td>
                                    <td className="pc-desc-cell" title={op.description || ''}>
                                        {op.description || ''}
                                    </td>
                                    <td className="action-icons-cell">
                                        <label
                                            className={`pc-executed-toggle${togglingIds.includes(op.id) ? ' pc-executed-pending' : ''}`}
                                            title="Факт проведения платежа или поступления средств"
                                        >
                                            <input
                                                type="checkbox"
                                                className="pc-executed-checkbox"
                                                checked={Boolean(op.executed)}
                                                disabled={loading || saving || togglingIds.includes(op.id)}
                                                onChange={e => void handleToggleExecuted(op, e.target.checked)}
                                                aria-label={`Операция от ${formatIsoDate(op.date)} на сумму ${formatMoney(op.amount)} BYN проведена`}
                                            />
                                            <span className="pc-executed-label">проведено</span>
                                        </label>
                                        {isAuto ? (
                                            <span
                                                className="text-muted"
                                                title="Создано автоматически по завершению заказа"
                                            >
                                                Авто · заказ №{op.orderId}
                                            </span>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={() => onStartEdit(op)}
                                                    className="icon-btn edit-icon"
                                                    aria-label={`Редактировать операцию от ${formatIsoDate(op.date)} на сумму ${formatMoney(op.amount)} BYN`}
                                                    title="Редактировать"
                                                >
                                                    <FaEdit aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={saving}
                                                    onClick={() => onDelete(op.id)}
                                                    className="icon-btn delete-icon"
                                                    aria-label={`Удалить операцию от ${formatIsoDate(op.date)} на сумму ${formatMoney(op.amount)} BYN`}
                                                    title="Удалить"
                                                >
                                                    <FaTrashAlt aria-hidden="true" />
                                                </button>
                                            </>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}

                        {!loadError && draft !== null && editingId === null && (
                            <OperationFormRow
                                key="new"
                                draft={draft}
                                saving={saving}
                                minDate={minDate}
                                maxDate={maxDate}
                                onDraftChange={onDraftChange}
                                onSave={onSave}
                                onCancel={onCancel}
                            />
                        )}
                    </tbody>
                </table>
            </div>

            {draft !== null && (
                <>
                    {formError && (
                        <div className="pc-form-error" role="alert">
                            {formError}
                        </div>
                    )}
                    <div className="action-buttons-container">
                        <button
                            type="button"
                            disabled={saving}
                            className="add-row-green-btn save-btn"
                            onClick={onSave}
                        >
                            {saving
                                ? 'Сохранение...'
                                : (editingId === null ? 'Сохранить новую операцию' : 'Сохранить изменения')}
                        </button>
                        <button
                            type="button"
                            disabled={saving}
                            className="add-row-green-btn cancel-btn"
                            onClick={onCancel}
                        >
                            Отмена
                        </button>
                    </div>
                </>
            )}
        </section>
    );
});
PaymentOperations.displayName = 'PaymentOperations';

export default PaymentOperations;
