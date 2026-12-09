"""Guard against class-based views routing HTTP methods their handlers cannot serve.

Detail views in this project subclass their collection views to reuse access helpers.
Without an explicit ``http_method_names``, a subclass silently inherits collection
handlers (for example ``post(request, restaurant_id)``) that cannot accept the detail
route's URL kwargs, so the request crashes with a TypeError and an HTTP 500 instead of
returning HTTP 405.
"""

import inspect

from django.test import SimpleTestCase
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.views import APIView

_IMPLICIT_METHODS = {"options", "head"}


def _iter_api_routes(patterns, inherited_kwargs=()):
    for entry in patterns:
        kwargs = (*inherited_kwargs, *entry.pattern.converters.keys())
        if isinstance(entry, URLResolver):
            yield from _iter_api_routes(entry.url_patterns, kwargs)
        elif isinstance(entry, URLPattern):
            yield entry, kwargs


class RouteMethodContractTests(SimpleTestCase):
    def test_every_routed_api_view_handler_accepts_its_url_kwargs(self):
        checked = 0
        problems = []
        for pattern, url_kwargs in _iter_api_routes(get_resolver().url_patterns):
            view_class = getattr(pattern.callback, "view_class", None)
            # Router-generated viewsets map actions explicitly and are not affected.
            if view_class is None or getattr(pattern.callback, "actions", None):
                continue
            if not issubclass(view_class, APIView):
                continue
            for method in view_class.http_method_names:
                if method in _IMPLICIT_METHODS or not hasattr(view_class, method):
                    continue
                handler = getattr(view_class, method)
                arguments = {name: 1 for name in url_kwargs}
                try:
                    inspect.signature(handler).bind(object(), object(), **arguments)
                except TypeError as error:
                    problems.append(
                        f"{method.upper()} {pattern.pattern} -> "
                        f"{view_class.__name__}.{method}: {error}"
                    )
                checked += 1

        self.assertGreater(checked, 20, "Route discovery found too few API handlers.")
        self.assertEqual(problems, [], "\n".join(problems))
