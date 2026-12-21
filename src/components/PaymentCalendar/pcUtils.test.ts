import { MATRIX_SECTIONS, getCategoryLabel, getCategoryOptions } from './pcMatrix';
import {
    formatDayMonth,
    formatIsoDate,
    formatMoney,
    formatMoneyCompact,
    getOperationsRange,
    getPeriodKey,
    isIsoDateInRange,
    parseAmountInput,
    validateOperationDraft,
} from './pcUtils';

const validDraft = {
    date: '2026-12-21',
    direction: 'EXPENSE' as const,
    category: 'ADVERTISING' as const,
    account: 'CASH' as const,
    amount: '1500,50',
    description: '  Реклама у блогера  ',
};

describe('pcUtils: форматирование и разбор сумм', () => {
    it('форматирует деньги с копейками и разделителями разрядов', () => {
        expect(formatMoney(14204)).toMatch(/^14\s204,00$/);
        expect(formatMoney(-1234.5)).toMatch(/^-1\s234,50$/);
        expect(formatMoneyCompact(3000.5)).toMatch(/^3\s000,5$/);
        expect(formatMoneyCompact(3000)).toBe('3\u00a0000');
    });

    it('принимает запятую и точку, но не более двух знаков после разделителя', () => {
        expect(parseAmountInput('1500,50')).toBe(1500.5);
        expect(parseAmountInput('1500.50')).toBe(1500.5);
        expect(parseAmountInput('1 500,50')).toBe(1500.5);
        expect(parseAmountInput('-20,25')).toBe(-20.25);
        expect(parseAmountInput('1000,555')).toBeNull();
        expect(parseAmountInput('abc')).toBeNull();
        expect(parseAmountInput('')).toBeNull();
    });

    it('форматирует ISO-даты без сдвига часового пояса', () => {
        expect(formatIsoDate('2026-12-01')).toBe('01.12.2026');
        expect(formatDayMonth('2026-12-01')).toBe('01.12');
    });
});

describe('pcUtils: валидация черновика операции', () => {
    it('возвращает payload для корректного черновика', () => {
        const result = validateOperationDraft(validDraft);

        expect(result.error).toBeNull();
        expect(result.payload).toEqual({
            date: '2026-12-21',
            direction: 'EXPENSE',
            category: 'ADVERTISING',
            account: 'CASH',
            amount: 1500.5,
            description: 'Реклама у блогера',
        });
    });

    it('не пропускает ноль, отрицательную сумму и лишние знаки после запятой', () => {
        expect(validateOperationDraft({ ...validDraft, amount: '0' }).error).toBeTruthy();
        expect(validateOperationDraft({ ...validDraft, amount: '-10' }).error).toBeTruthy();
        expect(validateOperationDraft({ ...validDraft, amount: '10,999' }).error).toBeTruthy();
        expect(validateOperationDraft({ ...validDraft, amount: '' }).error).toBeTruthy();
    });

    it('не пропускает приходную статью в расходе и слишком длинное описание', () => {
        const wrongCategory = validateOperationDraft({ ...validDraft, category: 'OTHER_INCOME' });
        expect(wrongCategory.payload).toBeNull();
        expect(wrongCategory.error).toContain('не соответствует');

        const longDescription = validateOperationDraft({
            ...validDraft,
            description: 'x'.repeat(501),
        });
        expect(longDescription.payload).toBeNull();
        expect(longDescription.error).toContain('500');
    });

    it('проверяет дату и попадание даты в период', () => {
        expect(validateOperationDraft({ ...validDraft, date: '2026-02-30' }).error).toBeTruthy();
        expect(isIsoDateInRange('2026-12-01', '2026-12-01', '2026-12-31')).toBe(true);
        expect(isIsoDateInRange('2027-01-01', '2026-12-01', '2026-12-31')).toBe(false);
    });
});

describe('pcUtils: период', () => {
    it('строит границы месяца и ISO-недели', () => {
        const date = new Date(2026, 11, 24);

        expect(getOperationsRange(date, 'MONTH')).toEqual({
            start: '2026-12-01',
            end: '2026-12-31',
        });
        expect(getOperationsRange(date, 'WEEK')).toEqual({
            start: '2026-12-21',
            end: '2026-12-27',
        });
    });

    it('даёт разные ключи месяцам и неделям', () => {
        const date = new Date(2026, 11, 24);
        expect(getPeriodKey(date, 'MONTH')).toBe('MONTH:2026-12');
        expect(getPeriodKey(date, 'WEEK')).toBe('WEEK:2026-12-21');
        expect(getPeriodKey(new Date(2027, 0, 5), 'WEEK')).toBe('WEEK:2027-01-04');
    });
});

describe('pcMatrix: статья «Реклама»', () => {
    it('использует код ADVERTISING', () => {
        const advertising = MATRIX_SECTIONS
            .flatMap(section => section.rows)
            .find(row => row.label === 'Реклама');

        expect(advertising?.category).toBe('ADVERTISING');
        expect(getCategoryLabel('ADVERTISING')).toBe('Реклама');
        expect(getCategoryOptions('EXPENSE')).toContain('ADVERTISING');
    });
});
