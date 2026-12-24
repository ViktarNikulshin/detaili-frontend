/**
 * Состояние «Платёжного календаря»: загрузка периода, операций и стартовых
 * остатков, а также запись операций и остатков.
 *
 * Сервер — единственный источник истины для расчётов. После любого изменения
 * данные периода перезагружаются: это дороже локального пересчёта, зато
 * остатки по счетам, кассовый разрыв и итоги всегда согласованы между собой.
 *
 * Запросы не накапливаются: устаревший ответ отбрасывается по счётчику
 * поколения, поэтому быстрые переключения периода не «догоняют» друг друга.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import moment from 'moment';
import { reportAPI } from '../../services/reportApi';
import {
    PcAccount,
    PcMode,
    PcOperation,
    PcOperationSave,
    PcPeriod,
} from '../../types/paymentCalendar';
import { getOperationsRange, getPeriodKey, toIsoDate } from './pcUtils';

/** Явно заданные стартовые остатки, приведённые к строкам (как их держит поле ввода). */
export type StartingBalances = Record<string, string>;

const normalizeBalances = (raw: Record<string, number | null> | null | undefined): StartingBalances => {
    const normalized: StartingBalances = {};
    Object.entries(raw ?? {}).forEach(([account, value]) => {
        normalized[account] = value === null || value === undefined ? '' : String(value);
    });
    return normalized;
};

export const usePaymentCalendar = () => {
    const [mode, setMode] = useState<PcMode>('MONTH');
    const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
    const [period, setPeriod] = useState<PcPeriod | null>(null);
    const [operations, setOperations] = useState<PcOperation[]>([]);
    const [startingBalances, setStartingBalances] = useState<StartingBalances>({});
    /** Значения явных остатков, последние подтверждённые сервером (база для сравнения при blur). */
    const [savedStartingBalances, setSavedStartingBalances] = useState<StartingBalances>({});
    const [loading, setLoading] = useState(false);
    const [operationsLoading, setOperationsLoading] = useState(false);
    const [operationsError, setOperationsError] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [savingAccount, setSavingAccount] = useState<PcAccount | null>(null);

    /** Счётчик поколения: более старый ответ не должен затирать более новый. */
    const generationRef = useRef(0);
    /** Ключ периода, данные которого сейчас лежат в состоянии. */
    const loadedKeyRef = useRef<string | null>(null);
    const mountedRef = useRef(true);
    /** Актуальный запрошенный период — по нему перезагружаем после сохранений. */
    const requestRef = useRef({ date: currentDate, mode });
    requestRef.current = { date: currentDate, mode };

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const monthLabel = useMemo(
        () => moment(currentDate).locale('ru').format('MMMM YYYY').toUpperCase(),
        [currentDate]
    );

    /** Полная перезагрузка выбранного периода. */
    const load = useCallback(async (date: Date, activeMode: PcMode) => {
        const generation = ++generationRef.current;
        const isStale = () => generation !== generationRef.current || !mountedRef.current;
        const key = getPeriodKey(date, activeMode);

        // При смене месяца/недели сразу убираем старые данные: иначе при ошибке
        // загрузки под новым заголовком оставалась бы матрица прошлого периода.
        if (loadedKeyRef.current !== key) {
            setPeriod(null);
            setOperations([]);
            setStartingBalances({});
            setSavedStartingBalances({});
        }
        setOperationsError(false);
        setLoading(true);
        setOperationsLoading(true);
        setError(null);

        const calendarDate = moment(date);
        const periodRequest = activeMode === 'MONTH'
            ? reportAPI.getPaymentCalendarMonth(calendarDate.year(), calendarDate.month() + 1)
            : reportAPI.getPaymentCalendarWeek(toIsoDate(date));
        const range = getOperationsRange(date, activeMode);
        const operationsRequest = reportAPI.getPaymentCalendarOperations(range.start, range.end);
        const balancesRequest = reportAPI.getPaymentCalendarBalances(
            calendarDate.year(),
            calendarDate.month() + 1
        );

        // Запросы идут параллельно и не роняют друг друга: если не ответил один,
        // остальные данные всё равно доедут до экрана.
        const [periodResult, operationsResult, balancesResult] =
            await Promise.allSettled([periodRequest, operationsRequest, balancesRequest]);

        if (isStale()) return;

        const failures: string[] = [];

        if (periodResult.status === 'fulfilled') {
            setPeriod(periodResult.value.data);
            loadedKeyRef.current = key;
        } else {
            console.error('Ошибка загрузки платёжного календаря:', periodResult.reason);
            loadedKeyRef.current = null;
            setPeriod(null);
            failures.push('Не удалось загрузить платёжный календарь.');
        }

        if (operationsResult.status === 'fulfilled') {
            setOperations(operationsResult.value.data ?? []);
        } else {
            console.error('Не удалось загрузить операции:', operationsResult.reason);
            setOperations([]);
            setOperationsError(true);
            failures.push('Не удалось загрузить список операций.');
        }

        if (balancesResult.status === 'fulfilled') {
            const normalized = normalizeBalances(balancesResult.value.data);
            setStartingBalances(normalized);
            setSavedStartingBalances(normalized);
        } else {
            console.error('Не удалось загрузить стартовые остатки:', balancesResult.reason);
            setStartingBalances({});
            setSavedStartingBalances({});
            failures.push('Не удалось загрузить стартовые остатки.');
        }

        if (failures.length > 0) setError(failures.join(' '));
        setLoading(false);
        setOperationsLoading(false);
    }, []);

    useEffect(() => {
        void load(currentDate, mode);
    }, [currentDate, mode, load]);

    /** Перезагрузка именно того периода, который выбран сейчас, а не того, что был на момент старта запроса. */
    const reload = useCallback(async () => {
        const { date, mode: activeMode } = requestRef.current;
        await load(date, activeMode);
    }, [load]);

    const createOperation = useCallback(async (payload: PcOperationSave) => {
        const response = await reportAPI.savePaymentCalendarOperation(payload);
        return response.data;
    }, []);

    const updateOperation = useCallback(async (id: number, payload: PcOperationSave) => {
        const response = await reportAPI.updatePaymentCalendarOperation(id, payload);
        return response.data;
    }, []);

    const deleteOperation = useCallback(async (id: number) => {
        await reportAPI.deletePaymentCalendarOperation(id);
    }, []);

    /**
     * Меняет только признак проведения. Остатки и кассовый разрыв не зависят
     * от этой отметки, поэтому период перезагружать не нужно.
     */
    const setOperationExecuted = useCallback(async (id: number, executed: boolean) => {
        const response = await reportAPI.setPaymentCalendarOperationExecuted(id, executed);
        setOperations(prev => prev.map(op => (op.id === id ? response.data : op)));
        return response.data;
    }, []);

    const saveStartingBalance = useCallback(async (account: PcAccount, amount: number) => {
        const { date } = requestRef.current;
        const calendarDate = moment(date);
        setSavingAccount(account);
        try {
            await reportAPI.savePaymentCalendarBalance(
                calendarDate.year(),
                calendarDate.month() + 1,
                account,
                amount
            );
            await reload();
        } finally {
            if (mountedRef.current) setSavingAccount(null);
        }
    }, [reload]);

    const resetStartingBalance = useCallback(async (account: PcAccount) => {
        const { date } = requestRef.current;
        const calendarDate = moment(date);
        setSavingAccount(account);
        try {
            await reportAPI.deletePaymentCalendarBalance(
                calendarDate.year(),
                calendarDate.month() + 1,
                account
            );
            await reload();
        } finally {
            if (mountedRef.current) setSavingAccount(null);
        }
    }, [reload]);

    return {
        // состояние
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
        // записи
        createOperation, updateOperation, deleteOperation, setOperationExecuted,
        saveStartingBalance, resetStartingBalance,
        reload,
    };
};
