from django.urls import path, register_converter
from django.urls.converters import StringConverter

from . import views


class FieldIdConverter(StringConverter):
    regex = "[0-9a-z][0-9a-z_.-]{0,39}"


register_converter(FieldIdConverter, "field_id")

urlpatterns = [
    path("status/", views.StatusView.as_view()),
    path("fields/", views.FieldListView.as_view()),
    path("fields/<field_id:field_id>/", views.FieldView.as_view()),
    path("advice/", views.AdviceView.as_view()),
    path("seasons/", views.SeasonView.as_view()),
    path("runs/", views.RunListView.as_view()),
    path("runs/<uuid:run_id>/", views.RunView.as_view()),
]
