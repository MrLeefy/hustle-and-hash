package com.mrleefy.dizzysdiner;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(DinerAccountPlugin.class);
        super.onCreate(state);
    }
}
