import React, { useCallback, useMemo, useState } from 'react';
import moment from 'moment';
import {
    PcAccount,
    PcBalance,
    PcMode,
    PcOperation,
    PC_ACCOUNTS,
} from '../../types/paymentCalendar';
import PaymentMatrix from './PaymentMatrix';
import PaymentOperations from './PaymentOperations';
import {
    MatrixRowConfig,
    getDefaultCategory,
    resolveCategoryForDirection,
} from './pcMatrix';
import { usePaymentCalendar } from './usePaymentCalendar';
import {
    formatDayMonth,
    formatIsoDate,
    formatMoney,
    getAccountLabel,
    isIsoDateInRange,
    parseAmountInput,
    toIsoDate,
    validateOperationDraft,
    OperationDraft,
} from './pcUtils';
import 'react-datepicker/dist/react-datepicker.css';
import './PaymentCalendar.css';

const ACCOUNTS = PC_ACCOUNTS;

const emptyDraft = (date: string): OperationDraft => ({
    date,
    direction: 'EXPENSE',
    category: getDefaultCategory('EXPENSE'),
    account: 'CASH',
    amount: '',
    description: '',
});

const scrollToOperations = (): void => {
    document.getElementById('pc-operations-anchor')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

const errorMessage = (err: unknown, fallback: string): string => {
    const axiosErr = err as { response?: { data?: { message?: string } | string } };
    if (typeof axiosErr?.response?.data === 'string') return axiosErr.response.data;
    return axiosErr?.response?.data?.message || fallback;
};

const PaymentCalendar: React.FC = () => {
    const {
        mode, setMode,
        currentDate, setCurrentDate,
        monthLabel,
        period,
        operations,
        startingBalances, setStartingBalances,
        savedStartingBalances,
        loading, operationsLoading, operationsError,
        error, setError,
        savingAccount,
        createOperation, updateOperation, deleteOperation, setOperationExecuted,
        saveStartingBalance, resetStartingBalance,
        reload,
    } = usePaymentCalendar();

    const [draft, setDraft] = useState<OperationDraft | null>(null);
    const [editingId, setEditingId] = useState<number | null>(null);
    const [savingOperation, setSavingOperation] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const busySaving = savingOperation || savingAccount !== null;

    const closeDraft = useCallback(() => {
        setDraft(null);
        setEditingId(null);
        setFormError(null);
    }, []);

    const confirmDiscardDraft = useCallback((): boolean => {
        if (draft === null) return true;
        return window.confirm('Несохранённый черновик операции будет потерян. Продолжить?');
    }, [draft]);

    const navigate = useCallback((getNext: (prev: Date) => Date) => {
        if (busySaving || !confirmDiscardDraft()) return;
        closeDraft();
        setCurrentDate(getNext);
    }, [busySaving, closeDraft, confirmDiscardDraft, setCurrentDate]);

    const handlePrev = useCallback(() => navigate(prev =>
        mode === 'MONTH'
            ? moment(prev).subtract(1, 'month').toDate()
            : moment(prev).subtract(7, 'days').toDate()
    ), [mode, navigate]);

    const handleNext = useCallback(() => navigate(prev =>
        mode === 'MONTH'
            ? moment(prev).add(1, 'month').toDate()
            : moment(prev).add(7, 'days').toDate()
    ), [mode, navigate]);

    const handleToday = useCallback(() => navigate(() => new Date()), [navigate]);

    const handleModeChange = useCallback((nextMode: PcMode) => {
        if (nextMode === mode || busySaving) return;
        if (!confirmDiscardDraft()) return;
        closeDraft();
        setMode(nextMode);
    }, [busySaving, closeDraft, confirmDiscardDraft, mode, setMode]);

    const periodLabel = useMemo(() => {
        if (!period || period.mode === 'MONTH') return monthLabel;
        return `${formatDayMonth(period.periodStart)} — ${formatIsoDate(period.periodEnd)}`;
    }, [monthLabel, period]);

    const balanceByAccount = useMemo(() => {
        const map: Record<string, PcBalance> = {};
        period?.balances?.forEach(balance => {
            map[balance.account] = balance;
        });
        return map;
    }, [period]);

    const gapStats = useMemo(() => {
        const gaps = (period?.days ?? []).filter(day => day.cashGap);
        if (gaps.length === 0) return null;
        const worst = gaps.reduce(
            (min, day) => Math.min(min, day.cumulativeBalance),
            gaps[0].cumulativeBalance
        );
        return { days: gaps.length, firstDate: gaps[0].date, worst };
    }, [period]);

    /** Правка черновика. Смена направления подтягивает совместимую статью. */
    const handleDraftChange = useCallback((patch: Partial<OperationDraft>) => {
        setFormError(null);
        setDraft(prev => {
            if (!prev) return prev;
            const next = { ...prev, ...patch };
            if (patch.direction !== undefined) {
                next.category = resolveCategoryForDirection(next.direction, null);
            } else if (patch.category !== undefined) {
                // Защита от сохранения расхода с приходной статьёй.
                next.category = resolveCategoryForDirection(next.direction, patch.category);
            }
            return next;
        });
    }, []);

    const handleStartAdd = useCallback(() => {
        if (savingOperation) return;
        setEditingId(null);
        setFormError(null);
        setError(null);
        // Дата по умолчанию всегда внутри открытого периода, а не «сегодня»
        // (сегодня может быть в другом месяце, и операция исчезла бы из матрицы).
        setDraft(emptyDraft(toIsoDate(currentDate)));
        scrollToOperations();
    }, [currentDate, savingOperation, setError]);

    const handleStartEdit = useCallback((operation: PcOperation) => {
        if (savingOperation) return;
        if (draft !== null && editingId !== operation.id && !confirmDiscardDraft()) return;
        setEditingId(operation.id);
        setFormError(null);
        setError(null);
        setDraft({
            date: operation.date,
            direction: operation.direction,
            category: operation.category,
            account: operation.account,
            amount: String(operation.amount),
            description: operation.description ?? '',
        });
        scrollToOperations();
    }, [confirmDiscardDraft, draft, editingId, savingOperation, setError]);

    const handleAddToCell = useCallback((date: string, row: MatrixRowConfig) => {
        if (!row.direction || savingOperation) return;
        if (!confirmDiscardDraft()) return;
        setEditingId(null);
        setFormError(null);
        setError(null);
        setDraft({
            ...emptyDraft(date),
            direction: row.direction,
            category: resolveCategoryForDirection(row.direction, row.category),
        });
        scrollToOperations();
    }, [confirmDiscardDraft, savingOperation, setError]);

    const handleCancel = useCallback(() => {
        if (savingOperation) return;
        closeDraft();
    }, [closeDraft, savingOperation]);

    const handleSave = useCallback(async () => {
        if (!draft || savingOperation) return;
        if (!period) {
            setFormError('Данные периода ещё не загружены.');
            return;
        }

        const validation = validateOperationDraft(draft);
        if (!validation.payload) {
            setFormError(validation.error || 'Проверьте заполнение операции.');
            return;
        }
        if (!isIsoDateInRange(validation.payload.date, period.periodStart, period.periodEnd)) {
            setFormError(
                `Дата операции должна быть в пределах выбранного периода: ` +
                `${formatIsoDate(period.periodStart)} — ${formatIsoDate(period.periodEnd)}.`
            );
            return;
        }

        setFormError(null);
        setError(null);
        setSavingOperation(true);
        try {
            if (editingId === null) {
                await createOperation(validation.payload);
            } else {
                await updateOperation(editingId, validation.payload);
            }
            closeDraft();
            // Перезагружаем период с сервера: так остатки по счетам, итоги и
            // кассовый разрыв гарантированно пересчитаны одной и той же логикой.
            await reload();
        } catch (err) {
            console.error(err);
            setError(errorMessage(err, 'Ошибка при сохранении операции.'));
        } finally {
            setSavingOperation(false);
        }
    }, [closeDraft, createOperation, draft, editingId, period, reload, savingOperation, setError, updateOperation]);

    const handleDelete = useCallback(async (id: number) => {
        if (savingOperation) return;
        const operation = operations.find(item => item.id === id);
        const operationLabel = operation
            ? `от ${formatIsoDate(operation.date)} на сумму ${formatMoney(operation.amount)} BYN`
            : 'выбранную операцию';
        if (!window.confirm(`Удалить ${operationLabel}?`)) return;

        setError(null);
        setSavingOperation(true);
        try {
            await deleteOperation(id);
            if (editingId === id) closeDraft();
            await reload();
        } catch (err) {
            console.error(err);
            setError(errorMessage(err, 'Ошибка при удалении операции.'));
        } finally {
            setSavingOperation(false);
        }
    }, [closeDraft, deleteOperation, editingId, operations, reload, savingOperation, setError]);

    const handleBalanceCommit = useCallback(async (account: PcAccount, rawValue: string) => {
        if (savingAccount !== null) return;

        const trimmed = rawValue.trim();
        const savedRaw = (savedStartingBalances[account] ?? '').trim();

        if (trimmed === '') {
            // Очистка поля не должна молча оставлять в силе старый явный остаток.
            if (savedRaw !== '') {
                setStartingBalances(prev => ({ ...prev, [account]: savedRaw }));
                setError('Пустое значение не сбрасывает явный остаток. Нажмите «Сбросить», чтобы вернуть авторасчёт.');
            }
            return;
        }

        const parsed = parseAmountInput(trimmed);
        if (parsed === null) {
            setError('Остаток должен быть числом, не более двух знаков после запятой.');
            setStartingBalances(prev => ({ ...prev, [account]: savedRaw }));
            return;
        }

        // Сравниваем с ранее сохранённым явным значением, а не с расчётным
        // opening: иначе любое снятие фокуса отправляло бы повторный POST.
        const savedParsed = savedRaw === '' ? null : parseAmountInput(savedRaw);
        if (savedParsed !== null && Math.abs(savedParsed - parsed) < 0.005) return;

        setError(null);
        try {
            await saveStartingBalance(account, parsed);
        } catch (err) {
            console.error('Ошибка сохранения стартового остатка:', err);
            setError(errorMessage(err, 'Не удалось сохранить стартовый остаток.'));
            setStartingBalances(prev => ({ ...prev, [account]: savedRaw }));
        }
    }, [saveStartingBalance, savedStartingBalances, savingAccount, setError, setStartingBalances]);

    const handleBalanceReset = useCallback(async (account: PcAccount) => {
        if (savingAccount !== null || (savedStartingBalances[account] ?? '').trim() === '') return;
        if (!window.confirm(`Сбросить явный остаток «${getAccountLabel(account)}» и вернуть авторасчёт?`)) return;

        setError(null);
        try {
            await resetStartingBalance(account);
        } catch (err) {
            console.error('Ошибка сброса стартового остатка:', err);
            setError(errorMessage(err, 'Не удалось сбросить стартовый остаток.'));
        }
    }, [resetStartingBalance, savedStartingBalances, savingAccount, setError]);

    const handleToggleExecuted = useCallback(async (
        operation: PcOperation,
        executed: boolean
    ): Promise<boolean> => {
        setError(null);
        try {
            await setOperationExecuted(operation.id, executed);
            return true;
        } catch (err) {
            console.error('Ошибка изменения факта проведения операции:', err);
            setError(errorMessage(err, 'Не удалось изменить факт проведения операции.'));
            return false;
        }
    }, [setError, setOperationExecuted]);

    const handleRetry = useCallback(() => {
        void reload();
    }, [reload]);

    return (
        <div className="report-container pc-container" aria-busy={loading || operationsLoading}>
            <div className="pc-header">
                <div className="month-navigation-inline">
                    <button
                        type="button"
                        className="arrow-btn"
                        onClick={handlePrev}
                        disabled={busySaving}
                        title="Назад"
                        aria-label="Предыдущий период"
                    >
                        &larr;
                    </button>
                    <span className="month-label" aria-live="polite">{periodLabel}</span>
                    <button
                        type="button"
                        className="arrow-btn"
                        onClick={handleNext}
                        disabled={busySaving}
                        title="Вперёд"
                        aria-label="Следующий период"
                    >
                        &rarr;
                    </button>
                    <button
                        type="button"
                        className="pc-today-btn"
                        onClick={handleToday}
                        disabled={busySaving}
                    >
                        Сегодня
                    </button>
                </div>

                <div className="pc-header-right">
                    <div className="pc-mode-switcher" role="group" aria-label="Период календаря">
                        <button
                            type="button"
                            className={mode === 'MONTH' ? 'active' : ''}
                            aria-pressed={mode === 'MONTH'}
                            disabled={busySaving}
                            onClick={() => handleModeChange('MONTH')}
                        >
                            Месяц
                        </button>
                        <button
                            type="button"
                            className={mode === 'WEEK' ? 'active' : ''}
                            aria-pressed={mode === 'WEEK'}
                            disabled={busySaving}
                            onClick={() => handleModeChange('WEEK')}
                        >
                            Неделя
                        </button>
                    </div>
                </div>
            </div>

            {error && (
                <div className="report-error pc-error" role="alert">
                    <span>{error}</span>
                    <button
                        type="button"
                        className="pc-link-btn"
                        onClick={handleRetry}
                        disabled={loading}
                    >
                        Повторить
                    </button>
                </div>
            )}
            {loading && (
                <div className="report-loading pc-loading" role="status">
                    Загрузка данных...
                </div>
            )}

            {period && (
                <div className="finance-summary-widgets-grid pc-summary-grid">
                    <div className="summary-widget income pc-summary-card">
                        <span className="widget-title">Общий остаток</span>
                        <span className={`widget-amount ${period.totalClosing >= 0 ? 'pc-positive' : 'pc-negative'}`}>
                            {formatMoney(period.totalClosing)} BYN
                        </span>
                        <span className="pc-widget-caption">на {formatIsoDate(period.periodEnd)}</span>
                    </div>

                    {ACCOUNTS.map(account => {
                        const balance = balanceByAccount[account];
                        const closing = balance?.closing;
                        return (
                            <div key={account} className="summary-widget pc-summary-card">
                                <span className="widget-title">{getAccountLabel(account)}</span>
                                <span className={`widget-amount ${(closing ?? 0) >= 0 ? 'pc-positive' : 'pc-negative'}`}>
                                    {balance ? `${formatMoney(closing)} BYN` : '—'}
                                </span>
                                <span className="pc-widget-caption">на конец периода</span>
                            </div>
                        );
                    })}

                    <div className={`summary-widget pc-summary-card pc-gap-summary ${gapStats ? 'expense pc-gap-widget' : 'pc-no-gap-widget'}`}>
                        <span className="widget-title">Кассовый разрыв</span>
                        <span className={`widget-amount ${gapStats ? 'pc-negative' : 'pc-positive'}`}>
                            {gapStats ? `⚠ ЕСТЬ (${gapStats.days} дн.)` : 'НЕТ'}
                        </span>
                        <span className="pc-widget-caption">
                            {gapStats
                                ? `с ${formatIsoDate(gapStats.firstDate)}, минимум ${formatMoney(gapStats.worst)} BYN`
                                : 'остаток не опускается ниже нуля'}
                        </span>
                    </div>
                </div>
            )}

            {mode === 'MONTH' && period && (
                <div className="pc-starting-balances">
                    <div className="pc-sb-heading">
                        <span className="pc-sb-label">
                            Остатки на начало периода ({monthLabel}):
                        </span>
                        <span className="pc-sb-hint">
                            Пустое поле — перенос из прошлого месяца. Значение в поле — явный остаток на 1-е число.
                        </span>
                    </div>
                    <div className="pc-sb-items">
                        {ACCOUNTS.map(account => {
                            const saved = (savedStartingBalances[account] ?? '').trim();
                            const opening = balanceByAccount[account]?.opening;
                            const inputId = `pc-sb-${account}`;
                            const actualId = `pc-sb-actual-${account}`;
                            return (
                                <div key={account} className="pc-sb-item">
                                    <label htmlFor={inputId} className="pc-sb-account">
                                        {getAccountLabel(account)}
                                    </label>
                                    <input
                                        id={inputId}
                                        type="text"
                                        inputMode="decimal"
                                        autoComplete="off"
                                        value={startingBalances[account] ?? ''}
                                        placeholder="Авто"
                                        disabled={savingAccount !== null}
                                        aria-describedby={actualId}
                                        onChange={e => setStartingBalances(prev => ({
                                            ...prev,
                                            [account]: e.target.value,
                                        }))}
                                        onBlur={e => void handleBalanceCommit(account, e.target.value)}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') e.currentTarget.blur();
                                        }}
                                        className="inline-input pc-sb-input"
                                    />
                                    <span className="pc-currency-tag">BYN</span>
                                    {saved !== '' ? (
                                        <>
                                            <span className="pc-sb-mode pc-sb-mode-manual">вручную</span>
                                            <button
                                                type="button"
                                                className="pc-link-btn pc-sb-reset"
                                                disabled={savingAccount !== null}
                                                onClick={() => void handleBalanceReset(account)}
                                                title="Сбросить явный остаток и вернуть авторасчёт"
                                            >
                                                Сбросить
                                            </button>
                                        </>
                                    ) : (
                                        <span className="pc-sb-mode">авто</span>
                                    )}
                                    <span id={actualId} className="pc-sb-actual">
                                        на начало: {opening === undefined ? '—' : `${formatMoney(opening)} BYN`}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {period && (
                <PaymentMatrix
                    period={period}
                    mode={mode}
                    onAddToCell={handleAddToCell}
                />
            )}

            <PaymentOperations
                operations={operations}
                loading={operationsLoading}
                loadError={operationsError}
                saving={savingOperation}
                draft={draft}
                editingId={editingId}
                formError={formError}
                periodStart={period?.periodStart}
                periodEnd={period?.periodEnd}
                onDraftChange={handleDraftChange}
                onStartAdd={handleStartAdd}
                onStartEdit={handleStartEdit}
                onCancel={handleCancel}
                onSave={handleSave}
                onDelete={handleDelete}
                onToggleExecuted={handleToggleExecuted}
                onRetry={handleRetry}
            />
        </div>
    );
};

export default PaymentCalendar;
