import json
import logging
from django.http import JsonResponse
from django.views.decorators.http import require_GET, require_POST
from django.views.decorators.csrf import ensure_csrf_cookie
from .providers import geocode, ProviderError
from .service import plan_trip

@require_GET
@ensure_csrf_cookie
def health(request):
    return JsonResponse({'status': 'ok'})

@require_GET
def locations(request):
    query = request.GET.get('q', '').strip()
    if not 2 <= len(query) <= 100:
        return JsonResponse({'error': 'Search using 2–100 characters'}, status=400)
    try:
        return JsonResponse({'results': geocode(query)})
    except ProviderError as exc:
        return JsonResponse({'error': str(exc)}, status=502)

@require_POST
def plan(request):
    try:
        return JsonResponse(plan_trip(json.loads(request.body)))
    except (ValueError, json.JSONDecodeError) as exc:
        return JsonResponse({'error': str(exc)}, status=400)
    except ProviderError as exc:
        return JsonResponse({'error': str(exc)}, status=502)
    except Exception:
        logging.exception('Unexpected route planning failure')
        return JsonResponse({'error': 'Unable to complete route analysis. Please try again.'}, status=500)
