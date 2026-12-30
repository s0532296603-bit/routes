import base64
from playwright.sync_api import sync_playwright
open("/tmp/a.pdf","wb").write(base64.b64decode(open("a.pdf.b64").read()))
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={"width":390,"height":844},geolocation={"latitude":32.0,"longitude":34.8},permissions=["geolocation"])
    pg=c.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.goto("https://s0532296603-bit.github.io/routes/"); pg.click("#dl")
    pg.wait_for_function("document.querySelector('#out').textContent.includes('ההורדה')",timeout=200000)
    print("INFO",pg.inner_text("#status"))
    pg.fill("#list","הרצל 5, חולון\nסוקולוב 12 חולון\nויצמן 3, כפר סבא\nבית אלפא 10, תל אביב\nאלון יגאל 19 בית שמש\nשלמה בובר 34 תל אביב")
    pg.click("#addList"); pg.wait_for_function("document.querySelector('#routeMsg').textContent.length>0",timeout=60000); print("INFO",pg.inner_text("#routeMsg"))
    pg.click("#sort"); pg.wait_for_function("document.querySelector('#routeMsg').textContent.includes('סודרו')",timeout=60000); print("INFO",pg.inner_text("#routeMsg"))
    for t in pg.locator(".stop").all_inner_texts(): print("INFO",t.split("\n")[0],"|",t.split("\n")[1][:70])
    pg.set_input_files("#file","/tmp/a.pdf"); pg.wait_for_function("document.querySelector('#routeMsg').textContent.includes('נקראו')",timeout=60000); print("INFO pdf:",pg.input_value("#list").replace("\n"," / "))
    print("INFO errors",errs); b.close()
