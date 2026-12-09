from common.pagination import StandardResultsSetPagination
from common.responses import accepted
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from domain.platform.services import record_export

from . import services
from .csv_exports import csv_download, metric_rows, serializer_rows
from .selectors import restaurant_for_report_access
from .serializers import (
    FinancialSummarySerializer,
    MenuItemSalesSerializer,
    OrderStatusBreakdownSerializer,
    OutstandingOrderSerializer,
    PaymentCollectionSerializer,
    PaymentMethodBreakdownSerializer,
    PerformanceSummarySerializer,
    ReportDateRangeSerializer,
    SalesTrendExportParametersSerializer,
    SalesTrendParametersSerializer,
    SalesTrendRowSerializer,
    TopSellingParametersSerializer,
)


class RestaurantReportView(APIView):
    parameter_serializer_class = ReportDateRangeSerializer

    def get(self, request, restaurant_id):
        restaurant, params = self.get_report_context(request, restaurant_id)
        return self.get_report(request, restaurant, **params)

    def get_report_context(self, request, restaurant_id):
        restaurant = restaurant_for_report_access(restaurant_id=restaurant_id, user=request.user)
        if restaurant is None:
            raise NotFound()
        date_range = self.parameter_serializer_class(data=request.query_params)
        date_range.is_valid(raise_exception=True)
        return restaurant, date_range.validated_data

    def get_report(self, request, restaurant, *, start_date, end_date):
        raise NotImplementedError


class RestaurantReportExportView(RestaurantReportView):
    def get(self, request, restaurant_id):
        restaurant, params = self.get_report_context(request, restaurant_id)
        response = self.get_export(request, restaurant, **params)
        # Exports are audited; unusual volume raises a platform security event.
        record_export(user=request.user, restaurant=restaurant, report=self.report_slug())
        return response

    @classmethod
    def report_slug(cls):
        name = cls.__name__.removesuffix("ExportView")
        return "".join(f"-{c.lower()}" if c.isupper() else c for c in name).lstrip("-")

    @staticmethod
    def filename(*, restaurant, report_name, start_date, end_date):
        return (
            f"restaurant-{restaurant.pk}-{report_name}-"
            f"{start_date.isoformat()}-{end_date.isoformat()}.csv"
        )

    def get_export(self, request, restaurant, *, start_date, end_date):
        raise NotImplementedError


class FinancialSummaryView(RestaurantReportView):
    def get_report(self, request, restaurant, *, start_date, end_date):
        data = services.financial_summary(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        return Response(FinancialSummarySerializer(data).data)


class PaymentMethodBreakdownView(RestaurantReportView):
    def get_report(self, request, restaurant, *, start_date, end_date):
        data = services.payment_method_breakdown(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        return Response(PaymentMethodBreakdownSerializer(data, many=True).data)


class OrderStatusBreakdownView(RestaurantReportView):
    def get_report(self, request, restaurant, *, start_date, end_date):
        data = services.order_status_breakdown(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        return Response(OrderStatusBreakdownSerializer(data, many=True).data)


class OutstandingPaymentsView(RestaurantReportView):
    def get_report(self, request, restaurant, *, start_date, end_date):
        orders = services.outstanding_orders(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(orders, request, view=self)
        return paginator.get_paginated_response(OutstandingOrderSerializer(page, many=True).data)


class SalesTrendView(RestaurantReportView):
    parameter_serializer_class = SalesTrendParametersSerializer

    def get_report(self, request, restaurant, *, start_date, end_date, grouping):
        rows = services.sales_trend(
            restaurant=restaurant,
            start_date=start_date,
            end_date=end_date,
            grouping=grouping,
        )
        return Response(SalesTrendRowSerializer(rows, many=True).data)


class TopSellingItemsView(RestaurantReportView):
    parameter_serializer_class = TopSellingParametersSerializer

    def get_report(self, request, restaurant, *, start_date, end_date, limit):
        rows = services.top_selling_items(
            restaurant=restaurant, start_date=start_date, end_date=end_date, limit=limit
        )
        return Response(MenuItemSalesSerializer(rows, many=True).data)


class RevenueByMenuItemView(RestaurantReportView):
    def get_report(self, request, restaurant, *, start_date, end_date):
        rows = services.revenue_by_menu_item(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(rows, request, view=self)
        return paginator.get_paginated_response(MenuItemSalesSerializer(page, many=True).data)


class PaymentCollectionView(RestaurantReportView):
    def get_report(self, request, restaurant, *, start_date, end_date):
        data = services.payment_collection(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        return Response(PaymentCollectionSerializer(data).data)


class PerformanceSummaryView(RestaurantReportView):
    def get_report(self, request, restaurant, *, start_date, end_date):
        data = services.performance_summary(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        return Response(PerformanceSummarySerializer(data).data)


class FinancialSummaryExportView(RestaurantReportExportView):
    def get_export(self, request, restaurant, *, start_date, end_date):
        data = FinancialSummarySerializer(
            services.financial_summary(
                restaurant=restaurant, start_date=start_date, end_date=end_date
            )
        ).data
        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name="financial-summary",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=("metric", "value"),
            rows=metric_rows(
                data,
                metrics=(
                    "total_order_value",
                    "total_amount_paid",
                    "total_refunded",
                    "total_outstanding",
                    "order_count",
                    "paid_order_count",
                    "partially_paid_order_count",
                    "unpaid_order_count",
                ),
            ),
        )


class PaymentMethodsExportView(RestaurantReportExportView):
    def get_export(self, request, restaurant, *, start_date, end_date):
        rows = services.payment_method_breakdown(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        columns = ("payment_method", "total_amount_paid", "transaction_count")
        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name="payment-methods",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=columns,
            rows=serializer_rows(PaymentMethodBreakdownSerializer, rows, columns=columns),
        )


class OrderStatusesExportView(RestaurantReportExportView):
    def get_export(self, request, restaurant, *, start_date, end_date):
        rows = services.order_status_breakdown(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        columns = ("status", "order_count", "total_order_value")
        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name="order-statuses",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=columns,
            rows=serializer_rows(OrderStatusBreakdownSerializer, rows, columns=columns),
        )


class OutstandingPaymentsExportView(RestaurantReportExportView):
    def get_export(self, request, restaurant, *, start_date, end_date):
        orders = services.outstanding_orders(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        columns = (
            "order_id",
            "status",
            "created_at",
            "customer_id",
            "table_id",
            "order_total",
            "paid_total",
            "outstanding_total",
            "payment_status",
        )
        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name="outstanding-payments",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=columns,
            rows=serializer_rows(
                OutstandingOrderSerializer,
                orders.iterator(chunk_size=1000),
                columns=("id", *columns[1:]),
            ),
        )


class SalesTrendsExportView(RestaurantReportExportView):
    parameter_serializer_class = SalesTrendExportParametersSerializer

    def get_export(self, request, restaurant, *, start_date, end_date, group_by):
        rows = services.sales_trend(
            restaurant=restaurant,
            start_date=start_date,
            end_date=end_date,
            grouping=group_by,
        )
        columns = (
            "period",
            "order_count",
            "gross_sales",
            "paid_amount",
            "outstanding_amount",
        )
        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name=f"sales-trends-{group_by}",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=columns,
            rows=serializer_rows(SalesTrendRowSerializer, rows, columns=columns),
        )


class TopSellingItemsExportView(RestaurantReportExportView):
    parameter_serializer_class = TopSellingParametersSerializer

    def get_export(self, request, restaurant, *, start_date, end_date, limit):
        rows = services.top_selling_items(
            restaurant=restaurant, start_date=start_date, end_date=end_date, limit=limit
        )
        columns = ("menu_item_id", "item_name", "quantity_sold", "gross_sales", "order_count")
        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name=f"top-selling-items-top-{limit}",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=columns,
            rows=serializer_rows(MenuItemSalesSerializer, rows, columns=columns),
        )


class RevenueByMenuItemExportView(RestaurantReportExportView):
    def get_export(self, request, restaurant, *, start_date, end_date):
        rows = services.revenue_by_menu_item(
            restaurant=restaurant, start_date=start_date, end_date=end_date
        )
        columns = ("menu_item_id", "item_name", "quantity_sold", "gross_sales", "order_count")
        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name="revenue-by-menu-item",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=columns,
            rows=serializer_rows(
                MenuItemSalesSerializer, rows.iterator(chunk_size=1000), columns=columns
            ),
        )


class PaymentCollectionExportView(RestaurantReportExportView):
    def get_export(self, request, restaurant, *, start_date, end_date):
        data = PaymentCollectionSerializer(
            services.payment_collection(
                restaurant=restaurant, start_date=start_date, end_date=end_date
            )
        ).data
        columns = (
            "record_type",
            "payment_method",
            "transaction_count",
            "total_amount_collected",
            "average_payment_amount",
        )

        def rows():
            yield [
                "summary",
                "",
                data["payment_count"],
                data["total_amount_collected"],
                data["average_payment_amount"],
            ]
            for method in data["by_method"]:
                yield [
                    "payment_method",
                    method["payment_method"],
                    method["transaction_count"],
                    method["total_amount_paid"],
                    "",
                ]

        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name="payment-collection",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=columns,
            rows=rows(),
        )


class PerformanceSummaryExportView(RestaurantReportExportView):
    def get_export(self, request, restaurant, *, start_date, end_date):
        data = PerformanceSummarySerializer(
            services.performance_summary(
                restaurant=restaurant, start_date=start_date, end_date=end_date
            )
        ).data
        return csv_download(
            filename=self.filename(
                restaurant=restaurant,
                report_name="performance-summary",
                start_date=start_date,
                end_date=end_date,
            ),
            columns=("metric", "value"),
            rows=metric_rows(
                data,
                metrics=(
                    "total_orders",
                    "gross_sales",
                    "amount_collected",
                    "outstanding_amount",
                    "average_order_value",
                    "paid_order_count",
                    "partially_paid_order_count",
                    "unpaid_order_count",
                    "payment_transaction_count",
                ),
            ),
        )


class ReportsEndpoint(APIView):
    """Keep the existing top-level reports placeholder route backward-compatible."""

    def get(self, request):
        return accepted("Reports API is prepared but not implemented.")
