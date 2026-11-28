import os,json,time,sys
from pathlib import Path
sys.path.insert(0,str(Path('SNAPTURE_BACKEND').resolve()))
os.environ['DJANGO_SETTINGS_MODULE']='config.settings'
import django
django.setup()
from django.conf import settings
settings.SNAPTURE_LOCAL_VISION_MODEL='qwen3-vl:2b'
settings.SNAPTURE_LOCAL_VISION_IMAGE_SIZE=384
from PIL import Image
from upcycling.local_vision import assess
path=Path('SNAPTURE_BACKEND/core/data/upcycling/2026-11-18-v1/coconut_bowl/finished_product-d65d291403cf.jpg')
checks=[('condition_bowl','condition',path,None),
('step_correct_bowl','project_step',path,[{'id':'step_0','instruction':'An open coconut-shell bowl with its interior visible is shown.'}]),
('step_wrong_bowl','project_step',path,[{'id':'step_0','instruction':'Three separate cardboard dividers are visibly assembled into an organizer.'}]),
('step_unclear','project_step',None,[{'id':'step_0','instruction':'An open coconut-shell bowl with its interior visible is shown.'}])]
results=[]
for name,purpose,path,criteria in checks:
 start=time.monotonic()
 try:
  im=Image.open(path) if path else Image.new('RGB',(384,384),'black')
  result=assess(im,purpose=purpose,criteria=criteria)
  row={'case':name,'seconds':round(time.monotonic()-start,2),'result':result}
 except Exception as error:row={'case':name,'seconds':round(time.monotonic()-start,2),'error':str(error)}
 results.append(row)
 Path('outputs/runtime/local-vision-compact-benchmark.json').write_text(json.dumps(results,indent=2),encoding='utf-8')
 print(json.dumps(row),flush=True)
