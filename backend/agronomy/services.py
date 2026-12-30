import logging
import os

log = logging.getLogger(__name__)

class FertilizerMLService:
    _model = None
    _preprocessor = None
    _target_le = None
    _explainer = None
    _feature_names = None

    @classmethod
    def load_model(cls):
        """Загрузка артефактов при первом запросе. Поля заполняются, только если загрузилось всё:
        иначе следующий запрос работал бы с моделью без объяснений."""
        import joblib       # тяжёлые библиотеки нужны только здесь: без них сервер стартует в несколько раз быстрее
        import shap
        import xgboost as xgb
        base_path = os.path.join(os.path.dirname(__file__), 'ml_models')
        try:
            preprocessor = joblib.load(os.path.join(base_path, 'preprocessor.joblib'))
            target_le = joblib.load(os.path.join(base_path, 'target_le.joblib'))
            model = xgb.XGBClassifier()
            model.load_model(os.path.join(base_path, 'model.json'))
            explainer = shap.TreeExplainer(model)
        except Exception:
            log.exception("Не удалось загрузить модель подбора удобрения")
            raise
        cat_features = preprocessor.named_transformers_['cat'].get_feature_names_out()
        num_features = preprocessor.named_transformers_['num'].feature_names_in_
        cls._feature_names = list(num_features) + list(cat_features)
        cls._preprocessor, cls._target_le, cls._explainer, cls._model = preprocessor, target_le, explainer, model

    @classmethod
    def predict(cls, data: dict) -> dict:
        import numpy as np
        import pandas as pd
        if cls._model is None:
            cls.load_model()

        input_df = pd.DataFrame([{
            'Temperature': data.get('temperature'),
            'Humidity': data.get('humidity'),
            'Moisture': data.get('moisture', 50),
            'Soil Type': data.get('soilType'),
            'Crop Type': data.get('cropType'),
            'Nitrogen': data.get('nitrogen'),
            'Potassium': data.get('potassium'),
            'Phosphorus': data.get('phosphorus'),
            'pH_Level': data.get('ph'),
            'Rainfall': data.get('rainfall'),
            # При обучении pandas прочитал «None» как пропуск, и категория называется nan.
            'Previous_Crop': np.nan if data.get('previousCrop', 'None') == 'None' else data['previousCrop'],
            'Season': data.get('season', 'Summer'),
            'Field_Orientation': data.get('fieldOrientation', 'Flat')
        }])

        input_df['Previous_Crop'] = input_df['Previous_Crop'].astype(object)    # столбец из одного nan стал бы числовым

        X_transformed = cls._preprocessor.transform(input_df)

        pred_idx = cls._model.predict(X_transformed)[0]
        probs = cls._model.predict_proba(X_transformed)[0]
        
        recommended_fert = cls._target_le.inverse_transform([pred_idx])[0]
        confidence = float(probs[pred_idx])

        shap_values_all = cls._explainer.shap_values(X_transformed)
        if isinstance(shap_values_all, list):
            current_shap_values = shap_values_all[pred_idx][0]
        else:
            current_shap_values = shap_values_all[0, :, pred_idx]

        shap_data = []
        for name, val in zip(cls._feature_names, current_shap_values):
            if abs(val) > 0.005:
                shap_data.append({
                    "feature": name, 
                    "impact": round(float(val), 4)
                })

        shap_data = sorted(shap_data, key=lambda x: abs(x['impact']), reverse=True)

        return {
            "recommended_fertilizer": recommended_fert,
            "confidence": round(confidence, 2),
            "insight_message": f"Основной фактор влияния: {shap_data[0]['feature'] if shap_data else 'сбалансированные показатели'}",
            "shap_values": shap_data
        }