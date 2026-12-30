import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** Состояние сервиса дозы. Пока он не ответил, вопрос повторяется. */
export const useNitrogenStatus = () =>
  useQuery({
    queryKey: ['nitrogen-status'],
    queryFn: api.status,
    refetchInterval: ({ state }) => (state.data?.state === 'ready' && !state.error ? false : 5000),
  });
