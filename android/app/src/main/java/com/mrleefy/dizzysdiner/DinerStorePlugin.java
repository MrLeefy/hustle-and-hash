package com.mrleefy.dizzysdiner;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClient.ProductType;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Google Play Billing for one-time products. The game decides what a purchase
 * gives, stores it, and only then calls finish. Until that happens Google keeps
 * listing the purchase, and refunds it after three days if it never does.
 * Every field is touched on the main thread only.
 */
@CapacitorPlugin(name = "DinerStore")
public final class DinerStorePlugin extends Plugin implements PurchasesUpdatedListener {
    private final Map<String, ProductDetails> products = new HashMap<>();
    private final List<Consumer<Boolean>> waiting = new ArrayList<>();
    private BillingClient client;
    private PluginCall buying;

    @Override public void load() {
        client = BillingClient.newBuilder(getContext())
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
    }

    @Override protected void handleOnDestroy() {
        client.endConnection();
    }

    private void onMain(Runnable task) {
        getActivity().runOnUiThread(task);
    }

    private static boolean ok(BillingResult result) {
        return result.getResponseCode() == BillingResponseCode.OK;
    }

    private void connected(PluginCall call, Runnable task) {
        onMain(() -> {
            if (client.isReady()) {
                task.run();
                return;
            }
            waiting.add(ready -> {
                if (ready) task.run();
                else unavailable(call);
            });
            if (waiting.size() > 1) return;
            client.startConnection(new BillingClientStateListener() {
                @Override public void onBillingSetupFinished(BillingResult result) {
                    release(ok(result));
                }
                @Override public void onBillingServiceDisconnected() {
                    release(false);
                }
            });
        });
    }

    private void release(boolean ready) {
        onMain(() -> {
            List<Consumer<Boolean>> tasks = new ArrayList<>(waiting);
            waiting.clear();
            for (Consumer<Boolean> task : tasks) task.accept(ready);
        });
    }

    private static void unavailable(PluginCall call) {
        call.reject("Google Play is not available right now.", "UNAVAILABLE");
    }

    @PluginMethod public void getProducts(PluginCall call) {
        List<QueryProductDetailsParams.Product> wanted = new ArrayList<>();
        try {
            JSArray ids = call.getArray("ids");
            for (int i = 0; i < ids.length(); i++) {
                wanted.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(ids.getString(i)).setProductType(ProductType.INAPP).build());
            }
        } catch (Exception invalid) {
            call.reject("Product IDs are required.", "INVALID");
            return;
        }
        QueryProductDetailsParams query = QueryProductDetailsParams.newBuilder().setProductList(wanted).build();
        connected(call, () -> client.queryProductDetailsAsync(query, (result, found) -> onMain(() -> {
            if (!ok(result)) {
                unavailable(call);
                return;
            }
            JSArray list = new JSArray();
            for (ProductDetails details : found.getProductDetailsList()) {
                ProductDetails.OneTimePurchaseOfferDetails offer = details.getOneTimePurchaseOfferDetails();
                if (offer == null) continue;
                products.put(details.getProductId(), details);
                // Google formats this for the player's own country and currency.
                list.put(new JSObject().put("id", details.getProductId()).put("price", offer.getFormattedPrice())
                    .put("micros", offer.getPriceAmountMicros()).put("currency", offer.getPriceCurrencyCode()));
            }
            call.resolve(new JSObject().put("products", list));
        })));
    }

    @PluginMethod public void buy(PluginCall call) {
        connected(call, () -> {
            ProductDetails details = products.get(call.getString("id", ""));
            ProductDetails.OneTimePurchaseOfferDetails offer = details == null ? null : details.getOneTimePurchaseOfferDetails();
            if (offer == null || buying != null) {
                unavailable(call);
                return;
            }
            BillingFlowParams.ProductDetailsParams.Builder item =
                BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(details);
            if (offer.getOfferToken() != null) item.setOfferToken(offer.getOfferToken());
            buying = call;
            BillingResult result = client.launchBillingFlow(getActivity(), BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(item.build())).build());
            if (!ok(result)) onPurchasesUpdated(result, null);
        });
    }

    /** Also runs for payments that clear later and purchases made on another device. */
    @Override public void onPurchasesUpdated(BillingResult result, List<Purchase> purchases) {
        onMain(() -> {
            PluginCall call = buying;
            buying = null;
            int code = result.getResponseCode();
            // Already owned means an earlier purchase still has to be delivered.
            boolean paid = code == BillingResponseCode.ITEM_ALREADY_OWNED;
            boolean pending = false;
            if (code == BillingResponseCode.OK && purchases != null) {
                for (Purchase purchase : purchases) {
                    paid |= purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED;
                    pending |= purchase.getPurchaseState() == Purchase.PurchaseState.PENDING;
                }
            }
            if (call == null) {
                if (paid) notifyListeners("purchasesChanged", new JSObject());
            } else if (paid || pending || code == BillingResponseCode.USER_CANCELED) {
                call.resolve(new JSObject().put("state", paid ? "purchased" : pending ? "pending" : "canceled"));
            } else {
                call.reject("The purchase did not finish.", "FAILED");
            }
        });
    }

    @PluginMethod public void getPurchases(PluginCall call) {
        QueryPurchasesParams query = QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build();
        connected(call, () -> client.queryPurchasesAsync(query, (result, purchases) -> {
            if (!ok(result)) {
                unavailable(call);
                return;
            }
            JSArray list = new JSArray();
            for (Purchase purchase : purchases) {
                if (purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
                for (String id : purchase.getProducts()) {
                    list.put(new JSObject().put("id", id).put("token", purchase.getPurchaseToken())
                        .put("acknowledged", purchase.isAcknowledged()));
                }
            }
            call.resolve(new JSObject().put("purchases", list));
        }));
    }

    @PluginMethod public void finish(PluginCall call) {
        String token = call.getString("token");
        if (token == null) {
            call.reject("A purchase token is required.", "INVALID");
            return;
        }
        connected(call, () -> {
            if (Boolean.TRUE.equals(call.getBoolean("consume", false))) {
                client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(token).build(),
                    (result, used) -> finished(call, result));
            } else {
                client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(token).build(),
                    result -> finished(call, result));
            }
        });
    }

    private static void finished(PluginCall call, BillingResult result) {
        // Not owned means an earlier try already finished it.
        if (ok(result) || result.getResponseCode() == BillingResponseCode.ITEM_NOT_OWNED) call.resolve();
        else unavailable(call);
    }
}
