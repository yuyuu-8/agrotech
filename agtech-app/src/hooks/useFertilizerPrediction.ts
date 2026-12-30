import { useMutation } from '@tanstack/react-query';
import axios from 'axios';
import type { FertilizerFormValues, PredictionResponse } from '../schema/fertilizerSchema';

const API_URL = `${import.meta.env.VITE_API_URL ?? 'http://localhost:8000'}/api/v1/predict/`;

const fetchPrediction = async (data: FertilizerFormValues): Promise<PredictionResponse> =>
  (await axios.post<PredictionResponse>(API_URL, data)).data;

export const useFertilizerPrediction = () => useMutation({ mutationFn: fetchPrediction });
