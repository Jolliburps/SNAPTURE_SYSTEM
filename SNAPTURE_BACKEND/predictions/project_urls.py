from django.urls import path

from . import project_views

urlpatterns = [
    path("", project_views.projects, name="projects"),
    path("<int:project_id>/", project_views.delete_project, name="delete-project"),
    path('<int:project_id>/restart/', project_views.restart_project, name='project-restart'),
    path('<int:project_id>/ideas/', project_views.project_ideas, name='project-ideas'),
    path("<int:project_id>/steps/<int:step_index>/", project_views.project_step, name="project-step"),
]
