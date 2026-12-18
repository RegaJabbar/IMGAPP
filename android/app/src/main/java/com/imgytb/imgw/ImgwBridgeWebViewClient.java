package com.imgytb.imgw;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

public class ImgwBridgeWebViewClient extends BridgeWebViewClient {
    public ImgwBridgeWebViewClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (ImgwApiHandler.shouldIntercept(request)) {
            return ImgwApiHandler.handle(request);
        }
        return super.shouldInterceptRequest(view, request);
    }
}
