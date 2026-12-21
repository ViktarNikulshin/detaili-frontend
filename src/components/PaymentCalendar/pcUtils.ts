import moment from 'moment';
import {
    PcAccount,
    PcCategory,
    PcDirection,
    PcMode,
    PcOperationSave,
    PC_ACCOUNT_LABELS,
} from '../../types/paymentCalendar';
import { getCategoryOptions } from './pcMatrix';

/** Черновик формы операции; сумма хранится строкой, чтобы поле ввода не «прыгало». */
export interface OperationDraft {
    date: string;
    direction: PcDirection;
    category: PcCategory;
    account: PcAccount;
    amount: string;
    description: string;
}

export interface DraftValidation {
    payload: PcOperationSave | null;
    error: string | null;
}

const moneyFormatter = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const compactMoneyFormatter = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
});

/** Денежная сумма для карточек, итогов и журнала: всегда две копейки. */
export const formatMoney = (value: number | null | undefined): string =>
    moneyFormatter.format(value ?? 0);

/** Компактная запись для ячеек матрицы: копейки не теряются, но не выводятся лишние нули. */
export const formatMoneyCompact = (value: number | null | undefined): string =>
    compactMoneyFormatter.format(value ?? 0);

export const toIsoDate = (value: moment.MomentInput): string =>
    moment(value).format('YYYY-MM-DD');

/** DD.MM.YYYY из ISO-даты без пересчёта часовых поясов. */
export const formatIsoDate = (isoDate: string): string => {
    const [year, month, day] = isoDate.split('-');
    return year && month && day ? `${day}.${month}.${year}` : isoDate;
};

export const formatDayMonth = (isoDate: string): string => {
    const [, month, day] = isoDate.split('-');
    return month && day ? `${day}.${month}` : isoDate;
};

export const getAccountLabel = (account: PcAccount | string): string =>
    PC_ACCOUNT_LABELS[account as PcAccount] ?? String(account);

/**
 * Разбирает сумму из поля ввода. Допускает запятую как десятичный разделитель
 * и не более двух знаков после неё. Для невалидного значения возвращает null.
 */
export const parseAmountInput = (raw: string): number | null => {
    const normalized = raw.trim().replace(/\s+/g, '').replace(',', '.');
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
};

export const isValidIsoDate = (value: string): boolean =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) && moment(value, 'YYYY-MM-DD', true).isValid();

export const isIsoDateInRange = (date: string, start: string, end: string): boolean =>
    date >= start && date <= end;

/** Проверка черновика до вызова API: ошибки показываем рядом с формой, а не в alert. */
export const validateOperationDraft = (draft: OperationDraft): DraftValidation => {
    if (!isValidIsoDate(draft.date)) {
        return { payload: null, error: 'Укажите корректную дату операции.' };
    }

    const amount = parseAmountInput(draft.amount);
    if (amount === null) {
        return {
            payload: null,
            error: 'Укажите сумму числом, не более двух знаков после запятой.',
        };
    }
    if (amount <= 0) {
        return { payload: null, error: 'Сумма должна быть больше нуля.' };
    }

    if (!getCategoryOptions(draft.direction).includes(draft.category)) {
        return {
            payload: null,
            error: 'Статья операции не соответствует выбранному направлению.',
        };
    }

    const description = draft.description.trim();
    if (description.length > 500) {
        return { payload: null, error: 'Описание не должно превышать 500 символов.' };
    }

    return {
        payload: {
            date: draft.date,
            direction: draft.direction,
            category: draft.category,
            account: draft.account,
            amount,
            description: description || undefined,
        },
        error: null,
    };
};

/** Интервал операций для выбранного режима и даты (неделя начинается с понедельника). */
export const getOperationsRange = (
    date: Date,
    mode: PcMode
): { start: string; end: string } => {
    if (mode === 'MONTH') {
        return {
            start: toIsoDate(moment(date).startOf('month')),
            end: toIsoDate(moment(date).endOf('month')),
        };
    }
    const start = moment(date).startOf('isoWeek');
    return {
        start: toIsoDate(start),
        end: toIsoDate(start.clone().add(6, 'days')),
    };
};

/** Ключ загруженного периода: помогает не показывать данные прошлого месяца под новым заголовком. */
export const getPeriodKey = (date: Date, mode: PcMode): string => {
    if (mode === 'MONTH') return `MONTH:${moment(date).format('YYYY-MM')}`;
    return `WEEK:${toIsoDate(moment(date).startOf('isoWeek'))}`;
};
