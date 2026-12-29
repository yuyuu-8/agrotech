import json
from pathlib import Path
from unittest import mock

from django.test import TestCase

from .models import PredictionHistory
from .services import FertilizerMLService

# Значения формы по умолчанию
FORM = dict(fieldId="field_1", nitrogen=20, phosphorus=45, potassium=30, temperature=22, humidity=65, moisture=45, rainfall=120, ph=6.5,
            soilType="Loamy", cropType="Wheat", previousCrop="None", season="Summer", fieldOrientation="Flat")
EXPECTED = Path(__file__).parent / "fixtures" / "predict_default.json"


class PredictTest(TestCase):
    def predict(self, **changes) -> dict:
        response = self.client.post("/api/v1/predict/", FORM | changes, content_type="application/json")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_default_form_gives_the_recorded_answer(self):
        """Ответ записан до появления модуля дозы азота: старый раздел не изменился (предшественник указан явно)."""
        answer, expected = self.predict(previousCrop="Cereals"), json.loads(EXPECTED.read_text())
        self.assertEqual(answer["recommended_fertilizer"], expected["recommended_fertilizer"])
        self.assertAlmostEqual(answer["confidence"], expected["confidence"], places=2)
        impacts = {s["feature"]: s["impact"] for s in answer["shap_values"]}
        for s in expected["shap_values"]:
            self.assertAlmostEqual(impacts[s["feature"]], s["impact"], places=3)
        self.assertEqual(PredictionHistory.objects.count(), 1)

    def test_no_previous_crop_is_a_known_category(self):
        """«None» при обучении стало категорией nan; раньше сайт присылал неизвестное значение, и признак терялся."""
        FertilizerMLService.load_model()
        real = FertilizerMLService._preprocessor
        self.assertIn("Previous_Crop_nan", FertilizerMLService._feature_names)
        with mock.patch.object(FertilizerMLService, "_preprocessor", mock.Mock(wraps=real)) as preprocessor:
            self.predict(previousCrop="None")
        (row,), _ = preprocessor.transform.call_args
        encoded = real.transform(row)[0]
        encoded = encoded.toarray()[0] if hasattr(encoded, "toarray") else encoded
        self.assertEqual(encoded[FertilizerMLService._feature_names.index("Previous_Crop_nan")], 1)

    def test_bad_input_is_refused(self):
        response = self.client.post("/api/v1/predict/", FORM | dict(ph=20), content_type="application/json")
        self.assertEqual(response.status_code, 400)
