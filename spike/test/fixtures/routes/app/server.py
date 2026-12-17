from fastapi import FastAPI

app = FastAPI()


@app.post("/orders")
def create_order():
    return {"created": True}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/info")
def info():
    return {"name": "routes"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app)
