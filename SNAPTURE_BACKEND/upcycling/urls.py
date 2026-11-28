from django.urls import path
from . import community_feed, views

urlpatterns=[
    path('capabilities/',views.capabilities),
    path('predictions/<int:prediction_id>/assessment/',views.assessment),
    path('predictions/<int:prediction_id>/result/',views.saved_result),
    path('predictions/<int:prediction_id>/projects/',views.project_suggestions),
    path('inventory/',views.inventory),path('inventory/<int:lot_id>/',views.inventory_detail),
    path('inventory/<int:lot_id>/prediction/',views.inventory_prediction),
    path('projects/<int:project_id>/',views.project_detail),
    path('projects/<int:project_id>/manual-confirmation/',views.enable_project_confirmation),
    path('projects/<int:project_id>/steps/<int:step_index>/',views.step_photo),
    path('projects/<int:project_id>/steps/<int:step_index>/progress-photo/',views.optional_step_photo),
    path('projects/<int:project_id>/community/',community_feed.project_submission),
    path('projects/<int:project_id>/final/',views.final_product),
    path('completions/',views.completions),path('community/',views.community),
    path('completions/<int:completion_id>/community/',community_feed.submission),
    path('community-feed/',community_feed.feed),
    path('community-feed/<int:post_id>/',community_feed.post_detail),
    path('community-feed/<int:post_id>/rating/',community_feed.rate_post),
    path('community-feed/<int:post_id>/comments/',community_feed.post_comments),
    path('community-feed/<int:post_id>/comments/<int:comment_id>/',community_feed.delete_comment),
    path('community-feed/<int:post_id>/photos/<str:kind>/<int:photo_id>/',community_feed.post_photo),
    path('programs/<int:program_id>/submissions/',views.program_submissions),
    path('submissions/<int:submission_id>/',views.review_submission),
    path('media/<str:kind>/<int:pk>/',views.media),
]
