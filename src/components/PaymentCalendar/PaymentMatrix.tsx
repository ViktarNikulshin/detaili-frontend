/**
 * Матрица «статьи × дни» с закреплёнными левой и правой колонками.
 *
 * Компонент мемоизирован: изменения формы операции не должны перерисовывать
 * всю таблицу. Интерактивные ячейки — настоящие кнопки: в них можно попасть
 * с клавиатуры и нажать Enter/Space.
 */
import React, { memo, useCallback, useMemo } from 'react';
import moment from 'moment';
import { PcDay, PcMode, PcPeriod } from '../../types/paymentCalendar';
import { MatrixRowConfig, MATRIX_SECTIONS, WEEKDAYS_RU } from './pcMatrix';
import {
    formatDayMonth,
    formatIsoDate,
    formatMoney,
    formatMoneyCompact,
    toIsoDate,
} from './pcUtils';

interface RowProps {
    row: MatrixRowConfig;
    days: PcDay[];
    dayLabels: Record<string, string>;
    weekendDates: ReadonlySet<string>;
    todayStr: string;
    period: PcPeriod;
    onAddToCell: (date: string, row: MatrixRowConfig) => void;
}

const MatrixRow = memo<RowProps>(({
    row,
    days,
    dayLabels,
    weekendDates,
    todayStr,
    period,
    onAddToCell,
}) => {
    const isTotalRow = row.rowType === 'income-total' || row.rowType === 'expense-total';
    const isInteractive = Boolean(row.direction);
    const rowTotal = row.getTotalValue(period);

    const rowClassName = [
        isTotalRow ? 'pc-subtotal-row' : '',
        row.rowType === 'income-total' ? 'pc-income-subtotal' : '',
        row.rowType === 'expense-total' ? 'pc-expense-subtotal' : '',
    ].filter(Boolean).join(' ');

    return (
        <tr className={rowClassName}>
            <td className="pc-sticky-col pc-article-cell" title={row.label}>
                {row.label}
            </td>

            {days.map(day => {
                const value = row.getDayValue(day);
                const isToday = day.date === todayStr;
                const dayLabel = dayLabels[day.date];
                const className = [
                    'pc-val-cell',
                    isInteractive ? 'pc-clickable-cell' : '',
                    weekendDates.has(day.date) ? 'pc-weekend-col' : '',
                    isToday ? 'pc-today-col' : '',
                    row.rowType === 'income-total' && value > 0 ? 'pc-income-cell' : '',
                    row.rowType === 'expense-total' && value > 0 ? 'pc-expense-cell' : '',
                ].filter(Boolean).join(' ');

                // Доступное имя и подсказка используют одну и ту же информацию:
                // сумму с копейками, даже если в компактной ячейке они не показаны.
                const valueLabel = `${row.label}, ${dayLabel}: ${formatMoney(value)} BYN`;

                if (!isInteractive) {
                    return (
                        <td key={day.date} className={className} title={valueLabel}>
                            {value === 0 ? '' : formatMoneyCompact(value)}
                        </td>
                    );
                }

                return (
                    <td key={day.date} className={className}>
                        <button
                            type="button"
                            className="pc-cell-button"
                            onClick={() => onAddToCell(day.date, row)}
                            aria-label={`${valueLabel}. Добавить операцию`}
                            title={`${valueLabel} — нажмите, чтобы добавить операцию`}
                        >
                            {value !== 0 && (
                                <span className="pc-cell-value">{formatMoneyCompact(value)}</span>
                            )}
                            {value === 0 && (
                                <span className="pc-cell-plus" aria-hidden="true">+</span>
                            )}
                        </button>
                    </td>
                );
            })}

            <td
                title={`${row.label}: ${formatMoney(rowTotal)} BYN`}
                className={[
                    'pc-sticky-total pc-total-cell',
                    row.rowType === 'income-total' ? 'pc-income-cell' : '',
                    row.rowType === 'expense-total' ? 'pc-expense-cell' : '',
                ].filter(Boolean).join(' ')}
            >
                {formatMoneyCompact(rowTotal)}
            </td>
        </tr>
    );
});
MatrixRow.displayName = 'MatrixRow';

interface Props {
    period: PcPeriod;
    mode: PcMode;
    onAddToCell: (date: string, row: MatrixRowConfig) => void;
}

const PaymentMatrix = memo<Props>(({ period, mode, onAddToCell }) => {
    const days = period.days;

    // Пересчитываем «сегодня» при каждом рендере: страница может быть открыта
    // через полночь, а подсветка должна оставаться актуальной.
    const todayStr = toIsoDate(new Date());

    const dayLabels = useMemo(() => {
        const labels: Record<string, string> = {};
        days.forEach(day => {
            labels[day.date] = formatDayMonth(day.date);
        });
        return labels;
    }, [days]);

    const weekendDates = useMemo(() => {
        const dates = new Set<string>();
        days.forEach(day => {
            const isoWeekday = moment(day.date).isoWeekday();
            if (isoWeekday === 6 || isoWeekday === 7) dates.add(day.date);
        });
        return dates;
    }, [days]);

    const handleAddToCell = useCallback(
        (date: string, row: MatrixRowConfig) => onAddToCell(date, row),
        [onAddToCell]
    );

    const periodNetFlow = period.incomesTotal.total - period.paymentsTotal.total;
    const netFlowClass = periodNetFlow < 0 ? 'pc-negative' : periodNetFlow > 0 ? 'pc-positive' : '';

    return (
        <div className="table-wrapper no-border-radius-bottom pc-matrix-wrapper">
            <table
                className="report-table pc-matrix-table"
                aria-label="Платёжный календарь по статьям и дням"
            >
                <thead>
                    <tr>
                        <th scope="col" className="pc-sticky-col pc-corner-th">Статья (BYN)</th>
                        {days.map(day => {
                            const weekdayIdx = moment(day.date).isoWeekday() - 1;
                            return (
                                <th
                                    key={day.date}
                                    scope="col"
                                    className={[
                                        'pc-day-th',
                                        weekendDates.has(day.date) ? 'pc-weekend-col' : '',
                                        day.date === todayStr ? 'pc-today-col' : '',
                                        day.cashGap ? 'pc-gap-col-head' : '',
                                    ].filter(Boolean).join(' ')}
                                    title={`${WEEKDAYS_RU[weekdayIdx] ?? ''}, ${formatIsoDate(day.date)}`}
                                >
                                    <div className="pc-day-num">
                                        {mode === 'MONTH' ? moment(day.date).format('D') : dayLabels[day.date]}
                                    </div>
                                    <div className="pc-day-wd">{WEEKDAYS_RU[weekdayIdx] ?? ''}</div>
                                </th>
                            );
                        })}
                        <th scope="col" className="pc-sticky-total">Итого</th>
                    </tr>
                </thead>

                <tbody>
                    {MATRIX_SECTIONS.map(section => (
                        <React.Fragment key={section.sectionTitle}>
                            <tr className="pc-section-row">
                                <th scope="row" className="pc-sticky-col pc-section-title">
                                    {section.sectionTitle}
                                </th>
                                <td colSpan={days.length} className="pc-section-spacer" />
                                <td className="pc-sticky-total pc-section-spacer" />
                            </tr>

                            {section.rows.map(row => (
                                <MatrixRow
                                    key={row.key}
                                    row={row}
                                    days={days}
                                    dayLabels={dayLabels}
                                    weekendDates={weekendDates}
                                    todayStr={todayStr}
                                    period={period}
                                    onAddToCell={handleAddToCell}
                                />
                            ))}
                        </React.Fragment>
                    ))}

                    {/* Дневной баланс */}
                    <tr className="pc-summary-row pc-daily-balance-row">
                        <th scope="row" className="pc-sticky-col pc-article-cell">Дневной баланс</th>
                        {days.map(day => (
                            <td
                                key={day.date}
                                title={`Дневной баланс ${dayLabels[day.date]}: ${formatMoney(day.dayBalance)} BYN`}
                                className={[
                                    'pc-val-cell',
                                    weekendDates.has(day.date) ? 'pc-weekend-col' : '',
                                    day.dayBalance < 0 ? 'pc-negative' : day.dayBalance > 0 ? 'pc-positive' : '',
                                ].filter(Boolean).join(' ')}
                            >
                                {formatMoneyCompact(day.dayBalance)}
                            </td>
                        ))}
                        <td
                            title={`Итого за период: ${formatMoney(periodNetFlow)} BYN`}
                            className={`pc-sticky-total pc-total-cell ${netFlowClass}`}
                        >
                            {formatMoneyCompact(periodNetFlow)}
                        </td>
                    </tr>

                    {/* Накопительный остаток / кассовый разрыв */}
                    <tr className="pc-summary-row pc-cumulative-row">
                        <th
                            scope="row"
                            className="pc-sticky-col pc-article-cell"
                            title="Накопительный остаток на конец дня. Отрицательное значение — кассовый разрыв"
                        >
                            Остаток / разрыв
                        </th>
                        {days.map(day => {
                            const isGap = day.cashGap || day.cumulativeBalance < 0;
                            return (
                                <td
                                    key={day.date}
                                    title={
                                        isGap
                                            ? `Кассовый разрыв ${dayLabels[day.date]}: ${formatMoney(day.cumulativeBalance)} BYN`
                                            : `Остаток на ${dayLabels[day.date]}: ${formatMoney(day.cumulativeBalance)} BYN`
                                    }
                                    className={`pc-val-cell pc-cumulative-cell ${isGap ? 'pc-gap-cell' : 'pc-ok-cell'}`}
                                >
                                    {isGap && <span className="pc-gap-triangle" aria-hidden="true">▲</span>}
                                    <span>{formatMoneyCompact(day.cumulativeBalance)}</span>
                                </td>
                            );
                        })}
                        <td
                            title={`Остаток на конец периода: ${formatMoney(period.totalClosing)} BYN`}
                            className={[
                                'pc-sticky-total pc-total-cell pc-cumulative-cell',
                                period.totalClosing < 0 || period.hasCashGap ? 'pc-gap-cell' : 'pc-ok-cell',
                            ].join(' ')}
                        >
                            {formatMoneyCompact(period.totalClosing)}
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
    );
});
PaymentMatrix.displayName = 'PaymentMatrix';

export default PaymentMatrix;
