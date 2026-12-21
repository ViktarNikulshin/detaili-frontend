import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PaymentMatrix from './PaymentMatrix';
import { PcDay, PcPeriod } from '../../types/paymentCalendar';

const emptyDay = (date: string): PcDay => ({
    date,
    incomes: { orders: 0, other: 0, total: 0 },
    payments: {
        rent: 0, utilities: 0, salary: 0, materials: 0,
        taxes: 0, advertising: 0, other: 0, total: 0,
    },
    dayBalance: 0,
    cumulativeBalance: 100,
    cashGap: false,
});

const period: PcPeriod = {
    mode: 'MONTH',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-02',
    balances: [
        { account: 'CASH', opening: 100, net: 0, closing: 100 },
        { account: 'NON_CASH', opening: 0, net: 0, closing: 0 },
        { account: 'CURRENT_ACCOUNT', opening: 0, net: 0, closing: 0 },
    ],
    days: [
        {
            ...emptyDay('2026-12-01'),
            payments: {
                rent: 0, utilities: 0, salary: 0, materials: 0,
                taxes: 0, advertising: 1500.5, other: 0, total: 1500.5,
            },
            dayBalance: -1500.5,
            cumulativeBalance: -1400.5,
            cashGap: true,
        },
        emptyDay('2026-12-02'),
    ],
    incomesTotal: { orders: 0, other: 0, total: 0 },
    paymentsTotal: {
        rent: 0, utilities: 0, salary: 0, materials: 0,
        taxes: 0, advertising: 1500.5, other: 0, total: 1500.5,
    },
    totalOpening: 100,
    totalClosing: 100,
    hasCashGap: true,
};

describe('PaymentMatrix', () => {
    it('показывает рекламу и даёт добавить операцию с клавиатурно-доступной кнопки', () => {
        const onAddToCell = jest.fn();

        render(
            <PaymentMatrix period={period} mode="MONTH" onAddToCell={onAddToCell} />
        );

        expect(screen.getByText('Реклама')).toBeInTheDocument();
        expect(screen.getAllByText(/1\s500,5/).length).toBeGreaterThan(0);

        const advertisingCell = screen.getAllByRole('button').find(button =>
            button.getAttribute('aria-label')?.includes('Реклама, 01.12') ?? false
        );
        expect(advertisingCell).toBeDefined();
        expect(advertisingCell).toHaveAttribute(
            'aria-label',
            expect.stringMatching(/1\s500,50 BYN/)
        );

        fireEvent.click(advertisingCell as HTMLButtonElement);

        expect(onAddToCell).toHaveBeenCalledTimes(1);
        expect(onAddToCell).toHaveBeenCalledWith(
            '2026-12-01',
            expect.objectContaining({ category: 'ADVERTISING', direction: 'EXPENSE' })
        );
    });
});
