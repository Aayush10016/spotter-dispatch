from django.urls import path
from django.views.generic import TemplateView
from routing.views import health, locations, plan

urlpatterns = [path('api/health/', health), path('api/locations/', locations), path('api/plan/', plan), path('', TemplateView.as_view(template_name='index.html'))]
