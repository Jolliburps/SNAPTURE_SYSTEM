from django.urls import path
from cesd import views
from cesd import integration
from cesd import experience

urlpatterns = [
    path('api/cesd/csrf/', views.csrf),
    path('api/cesd/login/', views.login),
    path('api/cesd/logout/', views.logout),
    path('api/cesd/me/', views.me),
    path('api/cesd/password/request/', views.password_request),
    path('api/cesd/password/confirm/', views.password_confirm),
    path('api/cesd/staff/', views.staff),
    path('api/cesd/staff/<int:pk>/', views.staff),
    path('api/cesd/activity/', views.activity),
    path('api/cesd/metadata/', views.metadata),
    path('api/cesd/reports/', views.reports),
    path('api/cesd/dashboard/', views.dashboard),
    path('api/cesd/resources/', experience.resources),
    path('api/cesd/community/', experience.community),
    path('api/cesd/community/<int:pk>/', experience.community),
    path('api/cesd/community/<int:pk>/photos/<str:kind>/<int:photo_id>/', experience.community_photo),
    path('api/cesd/recognition-events/', views.recognition_events),
    path('api/cesd/project-reports/', experience.project_reports),
    path('api/cesd/integration/', integration.status),
    path('api/cesd/files/<str:resource>/<int:pk>/', views.file_view, name='cesd-file'),
    path('api/cesd/<str:resource>/', views.records),
    path('api/cesd/<str:resource>/<int:pk>/', views.records),
    path('api/learning/', views.learning),
    path('api/collection/', views.collection),
    path('api/announcements/', views.announcements),
    path('api/cesd-events/', views.events),
    path('api/rewarded-projects/', views.rewarded_projects),
    path('api/rewarded-projects/<int:pk>/', views.rewarded_projects),
]
