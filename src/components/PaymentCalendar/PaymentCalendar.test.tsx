import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PaymentCalendar from './PaymentCalendar';
import { reportAPI } from '../../services/reportApi';
import { PcDay, PcPeriod } from '../../types/paymentCalendar';

// date-fns v4 поставляет локаль в ESM, который Jest из CRA 5 не трансформирует.
// Подменяем точку входа на CommonJS-сборку той же локали.
jest.mock('date-fns/locale', () => jest.requireActual('date-fns/locale.cjs'));

jest.mock('../../services/reportApi', () => ({
    reportAPI: {
        getPaymentCalendarMonth: jest.fn(),
        getPaymentCalendarWeek: jest.fn(),
        getPaymentCalendarOperations: jest.fn(),
        getPaymentCalendarBalances: jest.fn(),
        savePaymentCalendarOperation: jest.fn(),
        updatePaymentCalendarOperation: jest.fn(),
        deletePaymentCalendarOperation: jest.fn(),
        setPaymentCalendarOperationExecuted: jest.fn(),
        savePaymentCalendarBalance: jest.fn(),
        deletePaymentCalendarBalance: jest.fn(),
    },
}));

const api = reportAPI as unknown as Record<string, jest.Mock>;

const ok = (data: unknown) => Promise.resolve({ data });

const emptyDay = (date: string, cumulative: number): PcDay => ({
    date,
    incomes: { orders: 0, other: 0, total: 0 },
    payments: {
        rent: 0, utilities: 0, salary: 0, materials: 0,
        taxes: 0, advertising: 0, other: 0, total: 0,
    },
    dayBalance: 0,
    cumulativeBalance: cumulative,
    cashGap: false,
});

// Тест не зависит от календарной даты запуска: фикстура строится для текущего месяца,
// который по умолчанию открывает календарь.
const NOW = new Date();
const YEAR = NOW.getFullYear();
const MONTH = NOW.getMonth() + 1;
const MONTH_PAD = String(MONTH).padStart(2, '0');
const DAYS_IN_MONTH = new Date(YEAR, MONTH, 0).getDate();
const FIRST_DATE = `${YEAR}-${MONTH_PAD}-01`;
const LAST_DATE = `${YEAR}-${MONTH_PAD}-${String(DAYS_IN_MONTH).padStart(2, '0')}`;
const FIRST_DAY_LABEL = `01.${MONTH_PAD}`;

const makePeriod = (afterAdvertisingExpense: boolean): PcPeriod => {
    const dates = Array.from({ length: DAYS_IN_MONTH }, (_, index) =>
        `${YEAR}-${MONTH_PAD}-${String(index + 1).padStart(2, '0')}`
    );
    const cashClosing = afterAdvertisingExpense ? 8499.5 : 10000;
    const totalClosing = afterAdvertisingExpense ? 15499.5 : 17000;

    const days = dates.map((date, index) => {
        const day = emptyDay(date, totalClosing);
        if (afterAdvertisingExpense && index === 0) {
            day.payments = {
                rent: 0, utilities: 0, salary: 0, materials: 0,
                taxes: 0, advertising: 1500.5, other: 0, total: 1500.5,
            };
            day.dayBalance = -1500.5;
        }
        return day;
    });

    return {
        mode: 'MONTH',
        periodStart: FIRST_DATE,
        periodEnd: LAST_DATE,
        balances: [
            {
                account: 'CASH',
                opening: 10000,
                net: afterAdvertisingExpense ? -1500.5 : 0,
                closing: cashClosing,
            },
            { account: 'NON_CASH', opening: 5000, net: 0, closing: 5000 },
            { account: 'CURRENT_ACCOUNT', opening: 2000, net: 0, closing: 2000 },
        ],
        days,
        incomesTotal: { orders: 0, other: 0, total: 0 },
        paymentsTotal: {
            rent: 0, utilities: 0, salary: 0, materials: 0,
            taxes: 0, advertising: afterAdvertisingExpense ? 1500.5 : 0, other: 0,
            total: afterAdvertisingExpense ? 1500.5 : 0,
        },
        totalOpening: 17000,
        totalClosing,
        hasCashGap: false,
    };
};

const initialPeriod = makePeriod(false);
const updatedPeriod = makePeriod(true);
const manualOperation = {
    id: 11,
    date: FIRST_DATE,
    direction: 'EXPENSE' as const,
    category: 'RENT' as const,
    account: 'CASH' as const,
    amount: 1200,
    description: 'Аренда за декабрь',
    sourceType: 'MANUAL' as const,
    executed: false,
};

const flushUpdates = async () => {
    await act(async () => {
        for (let i = 0; i < 20; i++) await Promise.resolve();
    });
};

beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = jest.fn();
    Object.values(api).forEach(mock => mock.mockReset());

    api.getPaymentCalendarMonth.mockReturnValue(ok(initialPeriod));
    api.getPaymentCalendarOperations.mockReturnValue(ok([]));
    api.getPaymentCalendarBalances.mockReturnValue(ok({
        CASH: null,
        NON_CASH: null,
        CURRENT_ACCOUNT: null,
    }));
});

describe('PaymentCalendar', () => {
    it('показывает все счета и фактические входящие остатки при пустых явных полях', async () => {
        render(<PaymentCalendar />);

        expect(await screen.findByText('Общий остаток')).toBeInTheDocument();
        expect(screen.getAllByText(/Касса \(BYN\)/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Карт-счёт/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Расчётный счёт/).length).toBeGreaterThan(0);

        // Третий счёт больше не теряется в сводке, а пустые поля не выглядят как нулевой остаток.
        expect(screen.getByText(/^5\s000,00 BYN$/)).toBeInTheDocument();
        expect(screen.getByText(/^2\s000,00 BYN$/)).toBeInTheDocument();
        expect(screen.getAllByPlaceholderText('Авто')).toHaveLength(3);
        expect(screen.getByText(/на начало: 10\s000,00 BYN/)).toBeInTheDocument();
        await waitFor(() => {
            expect(screen.queryByText('Загрузка данных...')).not.toBeInTheDocument();
        });
        await flushUpdates();
    });

    it('после сохранения операции перезагружает период и показывает пересчитанный остаток', async () => {
        api.getPaymentCalendarMonth.mockReset();
        api.getPaymentCalendarMonth
            .mockReturnValueOnce(ok(initialPeriod))
            .mockReturnValueOnce(ok(updatedPeriod));
        api.savePaymentCalendarOperation.mockReturnValue(ok({ id: 1 }));

        render(<PaymentCalendar />);
        await screen.findByText('Общий остаток');

        const advertisingCell = screen.getAllByRole('button').find(button =>
            button.getAttribute('aria-label')?.includes(`Реклама, ${FIRST_DAY_LABEL}`) ?? false
        );
        expect(advertisingCell).toBeDefined();
        fireEvent.click(advertisingCell as HTMLButtonElement);

        const amountInput = screen.getByLabelText('Сумма операции в BYN');
        expect(amountInput).toHaveFocus();
        fireEvent.change(amountInput, { target: { value: '1500,5' } });
        fireEvent.click(screen.getByRole('button', { name: 'Сохранить новую операцию' }));

        await waitFor(() => {
            expect(api.savePaymentCalendarOperation).toHaveBeenCalledWith({
                date: FIRST_DATE,
                direction: 'EXPENSE',
                category: 'ADVERTISING',
                account: 'CASH',
                amount: 1500.5,
                description: undefined,
            });
        });

        // После сохранения период загружается заново — источник истины сервер.
        await waitFor(() => {
            expect(api.getPaymentCalendarMonth).toHaveBeenCalledTimes(2);
        });
        expect(await screen.findByText(/15\s499,50 BYN/)).toBeInTheDocument();
        expect(screen.getByText(/8\s499,50 BYN/)).toBeInTheDocument();
        await waitFor(() => {
            expect(screen.queryByText('Загрузка данных...')).not.toBeInTheDocument();
        });
        await flushUpdates();
    });

    it('показывает ошибку загрузки и не рисует пустую матрицу под чужим периодом', async () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        api.getPaymentCalendarMonth.mockReset();
        api.getPaymentCalendarMonth.mockRejectedValue(new Error('network'));
        api.getPaymentCalendarOperations.mockRejectedValue(new Error('network'));

        render(<PaymentCalendar />);

        expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить платёжный календарь.');
        expect(screen.queryByRole('table', { name: 'Платёжный календарь по статьям и дням' })).not.toBeInTheDocument();
        await flushUpdates();
        consoleError.mockRestore();
    });

    it('сохраняет изменённый стартовый остаток и не пересохраняет неизменный явный остаток', async () => {
        api.savePaymentCalendarBalance.mockReturnValue(ok({}));

        const first = render(<PaymentCalendar />);
        await screen.findByText('Общий остаток');

        const cashInput = screen.getByLabelText('Касса (BYN)');
        await act(async () => {
            cashInput.focus();
            fireEvent.change(cashInput, { target: { value: '12000' } });
            fireEvent.focusOut(cashInput);
            for (let i = 0; i < 10; i++) await Promise.resolve();
        });

        await waitFor(() => {
            expect(api.savePaymentCalendarBalance).toHaveBeenCalledWith(YEAR, MONTH, 'CASH', 12000);
        });
        await waitFor(() => {
            expect(api.getPaymentCalendarMonth).toHaveBeenCalledTimes(2);
        });
        await waitFor(() => {
            expect(screen.getByLabelText('Касса (BYN)')).toBeEnabled();
        });
        await waitFor(() => {
            expect(screen.queryByText('Загрузка данных...')).not.toBeInTheDocument();
        });
        await flushUpdates();
        first.unmount();

        // Явный остаток 12000 при расчётном opening 10000: снятие фокуса без
        // изменений не должно отправлять повторный POST и перезагружать период.
        api.savePaymentCalendarBalance.mockClear();
        api.getPaymentCalendarMonth.mockReset();
        api.getPaymentCalendarMonth.mockReturnValue(ok(initialPeriod));
        api.getPaymentCalendarBalances.mockReturnValue(ok({
            CASH: 12000,
            NON_CASH: null,
            CURRENT_ACCOUNT: null,
        }));

        render(<PaymentCalendar />);
        await screen.findByText('Общий остаток');
        await waitFor(() => {
            expect(screen.queryByText('Загрузка данных...')).not.toBeInTheDocument();
        });
        await flushUpdates();
        const explicitInput = screen.getByLabelText('Касса (BYN)');
        expect(explicitInput).toHaveValue('12000');

        explicitInput.focus();
        fireEvent.focusOut(explicitInput);
        await Promise.resolve();
        expect(api.savePaymentCalendarBalance).not.toHaveBeenCalled();
        await flushUpdates();
    });

    it('отмечает факт проведения операции чекбоксом в колонке «Действия»', async () => {
        api.getPaymentCalendarOperations.mockReturnValue(ok([manualOperation]));
        api.setPaymentCalendarOperationExecuted.mockReturnValue(
            ok({ ...manualOperation, executed: true })
        );

        render(<PaymentCalendar />);
        await screen.findByText('Общий остаток');
        await waitFor(() => {
            expect(screen.getByText('Аренда за декабрь')).toBeInTheDocument();
        });

        const checkbox = screen.getByRole('checkbox', { name: /проведена/ });
        expect(checkbox).not.toBeChecked();
        expect(checkbox).toBeEnabled();

        fireEvent.click(checkbox);

        await waitFor(() => {
            expect(api.setPaymentCalendarOperationExecuted).toHaveBeenCalledWith(11, true);
        });
        await waitFor(() => {
            expect(screen.getByRole('checkbox', { name: /проведена/ })).toBeChecked();
        });
        await flushUpdates();
    });
});
