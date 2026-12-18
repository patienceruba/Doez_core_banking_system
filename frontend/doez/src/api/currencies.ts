import { api } from "./client";
import type {
    Currency, CurrencyDenomination, CurrencyRate,
    ExchangeRateHistory, CurrencyConvertResponse,
} from "./types";

export const CurrencyAPI = {
    list: (params?: boolean | { is_active?: boolean }) => {
        const isActive = typeof params === "boolean" ? params : params?.is_active;
        return api
            .get<Currency[]>("/currencies", {
                params: isActive !== undefined ? { is_active: isActive } : undefined,
            })
            .then((r) => r.data);
    },
    get: (code: string) => api.get<Currency>(`/currencies/${code}`).then((r) => r.data),
    create: (data: Partial<Currency>) => api.post<Currency>("/currencies", data).then((r) => r.data),
    update: (code: string, data: Partial<Currency>) =>
        api.patch<Currency>(`/currencies/${code}`, data).then((r) => r.data),

    listDenominations: (code: string) =>
        api.get<CurrencyDenomination[]>(`/currencies/${code}/denominations`).then(r => r.data),
    createDenomination: (data: Partial<CurrencyDenomination>) =>
        api.post<CurrencyDenomination>("/currencies/denominations", data).then(r => r.data),
    deleteDenomination: (id: string) =>
        api.delete(`/currencies/denominations/${id}`).then(r => r.data),

    getRate: (base: string, target: string) =>
        api.get<CurrencyRate>(`/currencies/rates/${base}/${target}`).then(r => r.data),
    setRate: (data: { base_currency_code: string; target_currency_code: string; rate: string; effective_date?: string }) =>
        api.post<CurrencyRate>("/currencies/rates", data).then(r => r.data),
    getRateHistory: (rateId: string) =>
        api.get<ExchangeRateHistory[]>(`/currencies/rates/${rateId}/history`).then(r => r.data),

    convert: (data: { from_currency: string; to_currency: string; amount: string }) =>
        api.post<CurrencyConvertResponse>("/currencies/convert", data).then(r => r.data),

    syncLiveRates: (baseCode: string = "USD") =>
        api.post<any>("/currencies/sync-live-rates", null, { params: { base_code: baseCode } }).then(r => r.data),

    getLiveRates: (baseCode: string = "USD") =>
        api.get<any>("/currencies/live-rates", { params: { base_code: baseCode } }).then(r => r.data),
};

export const CurrenciesAPI = CurrencyAPI;