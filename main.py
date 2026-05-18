from fastapi import FastAPI, HTTPException, Body, BackgroundTasks
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import os
import re
import tempfile
import zipfile
import shutil
from dotenv import load_dotenv
import httpx
import asyncio
import json

load_dotenv()

app = FastAPI(title="Cinematic Visual Intelligence Engine API")

# Allow CORS for the frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PEXELS_API_KEY = os.getenv("PEXELS_API_KEY")
PIXABAY_API_KEY = os.getenv("PIXABAY_API_KEY")
YOUTUBE_API_KEY = os.getenv("YOUTUBE_API_KEY")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")

class AnalyzeRequest(BaseModel):
    script: str

@app.post("/api/analyze")
async def analyze_script(request: AnalyzeRequest):
    if not PEXELS_API_KEY or not PIXABAY_API_KEY:
        raise HTTPException(status_code=500, detail="Missing API Keys in .env file.")
        
    script = request.script
    
    sentences = re.split(r'[^.!?]+[.!?]+', script)
    sentences = [s.strip() for s in sentences if s.strip()]
    
    if not sentences:
        sentences = [script]
        
    results = []
    continuity = {"lighting": "Neutral", "aesthetic": "Standard", "camera": "Static"}
    
    async with httpx.AsyncClient(timeout=20.0) as client:
        for idx, sentence in enumerate(sentences):
            lower = sentence.lower()
            search_query = "cinematic"
            keywords = ["cinematic"]
            
            # --- REAL OpenAI Integration ---
            if OPENAI_API_KEY:
                try:
                    prompt = f"Analyze this script line: '{sentence}'. Return a JSON with 3 keys: 'search_query' (max 3 words visual focus), 'keywords' (list of 2 short visual tags), 'lighting' (e.g. Dark, Golden Hour, Gritty, Bright)."
                    llm_resp = await client.post(
                        "https://api.openai.com/v1/chat/completions",
                        headers={"Authorization": f"Bearer {OPENAI_API_KEY}"},
                        json={
                            "model": "gpt-3.5-turbo",
                            "messages": [{"role": "user", "content": prompt}]
                        }
                    )
                    llm_data = llm_resp.json()
                    content = llm_data["choices"][0]["message"]["content"]
                    
                    json_str = re.search(r'\{.*\}', content.replace('\n', ''))
                    if json_str:
                        parsed = json.loads(json_str.group())
                        search_query = parsed.get("search_query", search_query)
                        keywords = parsed.get("keywords", keywords)
                        continuity["lighting"] = parsed.get("lighting", continuity["lighting"])
                except Exception as e:
                    print(f"OpenAI Parse Failed: {e}")
                    pass
            
            # Fallback Extraction
            if not OPENAI_API_KEY or search_query == "cinematic":
                if "economic" in lower or "collapse" in lower:
                    search_query = "stock market crash"
                    keywords = ["stock market crash", "panic"]
                    continuity["lighting"] = "Low-Key Dark"
                elif "military" in lower or "war" in lower:
                    search_query = "military soldiers"
                    keywords = ["military", "soldiers"]
                    continuity["lighting"] = "Gritty"
                elif "family" in lower or "warm" in lower:
                    search_query = "warm family"
                    keywords = ["family", "warm"]
                    continuity["lighting"] = "Warm Golden Hour"
                else:
                    words = [w for w in re.sub(r'[^a-z\s]', '', lower).split() if len(w) > 4]
                    if words:
                        search_query = words[0] + " cinematic"
                        keywords = [search_query]
            
            # Fetch from Pexels (Videos)
            pexels_headers = {"Authorization": PEXELS_API_KEY}
            try:
                pex_vid_resp = await client.get(
                    f"https://api.pexels.com/videos/search?query={search_query}&per_page=3", 
                    headers=pexels_headers
                )
                pex_vid_data = pex_vid_resp.json()
            except Exception as e:
                pex_vid_data = {"videos": []}
                
            # Fetch from Pixabay (Images)
            try:
                pix_img_resp = await client.get(
                    f"https://pixabay.com/api/?key={PIXABAY_API_KEY}&q={search_query}&image_type=photo&per_page=3"
                )
                pix_img_data = pix_img_resp.json()
            except Exception:
                pix_img_data = {"hits": []}
                
            # Fetch from YouTube
            yt_videos = []
            if YOUTUBE_API_KEY:
                try:
                    yt_resp = await client.get(
                        f"https://www.googleapis.com/youtube/v3/search?part=snippet&q={search_query}+cinematic+b-roll&key={YOUTUBE_API_KEY}&type=video&maxResults=1"
                    )
                    yt_data = yt_resp.json()
                    if yt_data.get("items"):
                        yt_item = yt_data["items"][0]
                        yt_videos.append({
                            "title": yt_item["snippet"]["title"],
                            "link": f"https://youtube.com/watch?v={yt_item['id']['videoId']}"
                        })
                except Exception:
                    pass
            
            if not yt_videos:
                yt_videos = [{"title": f"Cinematic References for {search_query}", "link": "#"}]
                
            # Process Videos
            stock_videos = []
            for i, vid in enumerate(pex_vid_data.get("videos", [])):
                video_files = vid.get("video_files", [])
                hd_file = next((f for f in video_files if f.get("quality") == "hd" and f.get("height", 0) >= 1080), None)
                if not hd_file and video_files:
                    hd_file = sorted(video_files, key=lambda x: x.get("width", 0), reverse=True)[0]
                
                if hd_file:
                    stock_videos.append({
                        "name": f"Pexels_Vid_{idx+1}_{i+1}.mp4",
                        "url": hd_file["link"],
                        "thumbnail": vid.get("image", "https://via.placeholder.com/150"),
                        "quality": f"{hd_file.get('height', '1080')}p",
                        "isVideo": True,
                        "score": 95 - (i * 5),
                        "source": "Pexels"
                    })
                    
            # Process Images
            images = []
            for i, img in enumerate(pix_img_data.get("hits", [])):
                images.append({
                    "name": f"Pixabay_Img_{idx+1}_{i+1}.jpg",
                    "url": img.get("largeImageURL", ""),
                    "thumbnail": img.get("webformatURL", "https://via.placeholder.com/150"),
                    "quality": "HD",
                    "isVideo": False,
                    "score": 92 - (i * 4),
                    "source": "Pixabay"
                })
                
            results.append({
                "sentence": sentence,
                "keywords": keywords,
                "stockVideos": stock_videos,
                "images": images,
                "ytVideos": yt_videos,
                "continuity": continuity.copy()
            })
            
    return {"results": results}

class ZipRequest(BaseModel):
    assets: list[dict]

def cleanup_temp_dir(path: str):
    shutil.rmtree(path, ignore_errors=True)

@app.post("/api/download_zip")
async def download_zip(request: ZipRequest, background_tasks: BackgroundTasks):
    if not request.assets:
        raise HTTPException(status_code=400, detail="No assets provided")

    temp_dir = tempfile.mkdtemp()
    zip_filename = os.path.join(temp_dir, "Cinematic_Assets.zip")
    
    async with httpx.AsyncClient(timeout=60.0, follow_redirects=True) as client:
        with zipfile.ZipFile(zip_filename, 'w') as zipf:
            for asset in request.assets:
                folder = asset.get("folder", "Assets")
                name = asset.get("name", "file")
                url = asset.get("url")
                
                if not url: continue
                
                try:
                    file_path = os.path.join(temp_dir, name)
                    # Download in chunks to save memory
                    with open(file_path, 'wb') as f:
                        async with client.stream("GET", url) as stream_resp:
                            stream_resp.raise_for_status()
                            async for chunk in stream_resp.aiter_bytes():
                                f.write(chunk)
                                
                    zipf.write(file_path, arcname=os.path.join(folder, name))
                except Exception as e:
                    print(f"Failed to zip {url}: {e}")
                    
    background_tasks.add_task(cleanup_temp_dir, temp_dir)
    return FileResponse(zip_filename, filename="Cinematic_Assets.zip", media_type="application/zip")

@app.get("/api/proxy_download")
async def proxy_download(url: str, name: str):
    async def fetch_stream():
        async with httpx.AsyncClient(timeout=60.0, follow_redirects=True) as client:
            async with client.stream("GET", url) as resp:
                resp.raise_for_status()
                async for chunk in resp.aiter_bytes():
                    yield chunk
                    
    return StreamingResponse(fetch_stream(), headers={"Content-Disposition": f'attachment; filename="{name}"'})

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run(app, host="0.0.0.0", port=port)
